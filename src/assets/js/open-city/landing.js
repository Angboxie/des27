// OPEN CITY page: the hero numbers count up the first time they come into view.
(function () {
  const numbers = document.querySelectorAll("[data-count]");
  if (!numbers.length || !("IntersectionObserver" in window)) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const format = new Intl.NumberFormat("en-AU");

  function countUp(el) {
    // "$3,500" -> prefix "$", target 3500; anything that isn't a plain number is left alone
    const match = el.textContent.trim().match(/^(\D*)([\d,]+)(\D*)$/);
    if (!match) return;
    const [, prefix, digits, suffix] = match;
    const target = Number(digits.replace(/,/g, ""));
    const start = performance.now();
    const duration = 1400;

    // hold the final width so the row doesn't shift while the digits change
    el.style.display = "inline-block";
    el.style.minWidth = el.getBoundingClientRect().width + "px";

    function frame(now) {
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 4);
      el.textContent = prefix + format.format(Math.round(target * eased)) + suffix;
      if (t < 1) requestAnimationFrame(frame);
      else el.style.minWidth = ""; // done: let the text set its own width again
    }
    requestAnimationFrame(frame);
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      countUp(entry.target);
    });
  }, { threshold: 0.6 });

  // measure widths in the real display font, not the wider fallback
  const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  ready.then(() => numbers.forEach((el) => observer.observe(el)));
})();

// Mentors: a row of photo panels with one open at a time. Pointing at a panel
// (with a mouse), tapping it or tabbing to it opens it and closes the rest.
(function () {
  const section = document.querySelector("[data-mentors]");
  if (!section) return;
  const row = section.querySelector(".ol-fan");
  const items = [...section.querySelectorAll("[data-mentor]")];
  if (!row || !items.length) return;

  function open(item) {
    items.forEach((other) => {
      const on = other === item;
      other.classList.toggle("is-open", on);
      other.querySelector(".ol-fan__tab").setAttribute("aria-expanded", String(on));
    });
  }

  // The bio is set to the width it will have once its panel is open, so the
  // words don't re-wrap while the panel is still sliding.
  function measure() {
    const style = getComputedStyle(row);
    const gap = parseFloat(style.columnGap) || 0;
    const grow = parseFloat(style.getPropertyValue("--open")) || 10;
    const unit = (row.clientWidth - gap * (items.length - 1)) / (items.length - 1 + grow);
    row.style.setProperty("--text-w", Math.round(unit * grow * 0.7) + "px");
  }

  const canHover = window.matchMedia("(hover: hover) and (min-width: 60em)");
  items.forEach((item) => {
    const tab = item.querySelector(".ol-fan__tab");
    tab.addEventListener("click", () => open(item));
    tab.addEventListener("focus", () => open(item));
    item.addEventListener("mouseenter", () => { if (canHover.matches) open(item); });
  });

  window.addEventListener("resize", measure);
  measure();
  section.classList.add("is-live");
  open(items[0]);
})();
