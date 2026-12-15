/** Horizontal rail — drag the drawer; photos translate inside each frame. */

/** Image is 140% wide. At rest show the right side (like object-position: 100%). */
const IMAGE_WIDTH = 1.4;
const MAX_SHIFT = (1 - 1 / IMAGE_WIDTH) * 100;
const IDLE_HINT_MS = 3000;

export function panTransform(nextPercentage) {
  const x = ((100 + nextPercentage) / 100) * -MAX_SHIFT;
  return `translateX(${x.toFixed(3)}%)`;
}

export function bindRail(track, stage = track.parentElement) {
  const images = [...track.getElementsByClassName("rail-image")];
  const grip = track.querySelector(".rail-handle");
  const hintTarget = stage || track;

  track.dataset.mouseDownAt = "0";
  track.dataset.prevPercentage = "0";
  track.dataset.percentage = "0";

  let downX = 0;
  let dragged = false;
  let hovered = false;
  let idleTimer = 0;
  let bobAnim = null;
  let activePointer = null;

  const prefersReducedMotion = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  const stopBob = () => {
    bobAnim?.cancel();
    bobAnim = null;
    if (stage) hintTarget.style.transform = "translateY(-50%)";
    hintTarget.classList.remove("is-idle-hint");
  };

  const startBob = () => {
    if (!hintTarget || prefersReducedMotion() || hovered || bobAnim) return;
    hintTarget.classList.add("is-idle-hint");
    bobAnim = hintTarget.animate(
      [
        { transform: "translateY(-50%) translateX(0px)" },
        { transform: "translateY(-50%) translateX(-1.25rem)" },
        { transform: "translateY(-50%) translateX(1.25rem)" },
        { transform: "translateY(-50%) translateX(0px)" },
      ],
      {
        duration: 2400,
        iterations: Infinity,
        easing: "ease-in-out",
      }
    );
  };

  const stopIdleHint = () => {
    clearTimeout(idleTimer);
    idleTimer = 0;
    stopBob();
  };

  const scheduleIdleHint = () => {
    stopIdleHint();
    if (prefersReducedMotion() || hovered || track.dataset.mouseDownAt !== "0") return;
    idleTimer = window.setTimeout(() => {
      if (!hovered && track.dataset.mouseDownAt === "0") startBob();
    }, IDLE_HINT_MS);
  };

  const apply = (next) => {
    track.dataset.percentage = String(next);
    track.animate(
      { transform: `translate(${next}%, 0)` },
      { duration: 1200, fill: "forwards" }
    );
    const pan = panTransform(next);
    for (const image of images) {
      image.animate({ transform: pan }, { duration: 1200, fill: "forwards" });
    }
  };

  const beginDrag = (clientX, pointerId, target) => {
    stopIdleHint();
    downX = clientX;
    track.dataset.mouseDownAt = String(clientX);
    dragged = false;
    activePointer = pointerId;
    try {
      target?.setPointerCapture?.(pointerId);
    } catch {
      /* capture can fail on some targets; window listeners still move the rail */
    }
  };

  const endDrag = () => {
    if (track.dataset.mouseDownAt === "0") return;
    track.dataset.mouseDownAt = "0";
    track.dataset.prevPercentage = track.dataset.percentage || "0";
    activePointer = null;
    if (!hovered) scheduleIdleHint();
  };

  const moveDrag = (clientX, pointerId) => {
    if (track.dataset.mouseDownAt === "0") return;
    if (activePointer != null && pointerId != null && pointerId !== activePointer) return;
    if (Math.abs(clientX - downX) > 5) dragged = true;

    const mouseDelta = parseFloat(track.dataset.mouseDownAt) - clientX;
    const maxDelta = window.innerWidth / 2;
    const percentage = (mouseDelta / maxDelta) * -100;
    const next = Math.max(Math.min(parseFloat(track.dataset.prevPercentage) + percentage, 0), -100);
    apply(next);
  };

  for (const image of images) {
    image.style.transform = panTransform(0);
  }

  const markHover = () => {
    hovered = true;
    stopIdleHint();
  };

  const markLeave = () => {
    hovered = false;
    if (track.dataset.mouseDownAt === "0") scheduleIdleHint();
  };

  for (const el of [hintTarget, track]) {
    el.addEventListener("pointerenter", markHover);
    el.addEventListener("pointerleave", markLeave);
  }

  // Drag from the handle, cards, or any part of the drawer surface.
  const onPointerDown = (event) => {
    if (event.button != null && event.button !== 0) return;
    beginDrag(event.clientX, event.pointerId, event.currentTarget);
  };

  track.addEventListener("pointerdown", onPointerDown);
  grip?.addEventListener("pointerdown", onPointerDown);

  window.addEventListener("pointermove", (event) => {
    moveDrag(event.clientX, event.pointerId);
  });
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  track.querySelectorAll(".rail-card").forEach((card) => {
    card.addEventListener("click", (event) => {
      if (dragged) {
        event.preventDefault();
        event.stopPropagation();
        dragged = false;
        return;
      }
      const href = card.dataset.href;
      if (href) location.assign(href);
    });
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      const href = card.dataset.href;
      if (href) location.assign(href);
    });
  });

  window.addEventListener("dragstart", (event) => {
    if (track.contains(event.target)) event.preventDefault();
  });

  scheduleIdleHint();
}
