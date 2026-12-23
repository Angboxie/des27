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

// Mentors: a row of panels with one open at a time.
// On a computer the section holds still while you scroll and the panels open
// one after another; clicking a panel scrolls to its turn. On tablets and
// phones (and for people who ask for less motion) a tap opens a panel.
(function () {
  const section = document.querySelector("[data-mentors]");
  if (!section) return;
  const pin = section.querySelector(".ol-mentors__pin");
  const row = section.querySelector(".ol-fan");
  const items = [...section.querySelectorAll("[data-mentor]")];
  if (!pin || !row || !items.length) return;
  const scrolly = window.matchMedia("(min-width: 60em) and (prefers-reduced-motion: no-preference)");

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

  // --- scrolling through them ---
  // The section is made taller than the screen and its contents stick in
  // place (CSS, .is-scrolly); how far through that extra height the page has
  // scrolled picks the open panel.
  const stuckAt = () => parseFloat(getComputedStyle(pin).top) || 0;
  const travel = () => section.offsetHeight - pin.offsetHeight;
  let shown = -1;

  function follow() {
    if (!scrolly.matches) return;
    const done = (stuckAt() - section.getBoundingClientRect().top) / Math.max(travel(), 1);
    const index = Math.max(0, Math.min(items.length - 1, Math.floor(done * items.length)));
    if (index !== shown) { shown = index; open(items[index]); }
  }

  // scroll to the middle of a panel's turn
  function scrollToTurn(index) {
    const top = section.getBoundingClientRect().top + window.scrollY - stuckAt();
    window.scrollTo({ top: top + ((index + 0.5) / items.length) * travel(), behavior: "smooth" });
  }

  items.forEach((item, index) => {
    const tab = item.querySelector(".ol-fan__tab");
    tab.addEventListener("click", () => (scrolly.matches ? scrollToTurn(index) : open(item)));
    // tabbing along with the keyboard
    tab.addEventListener("keyup", (event) => { if (event.key === "Tab") (scrolly.matches ? scrollToTurn(index) : open(item)); });
  });

  function setMode() {
    section.classList.toggle("is-scrolly", scrolly.matches);
    shown = -1;
    measure();
    if (scrolly.matches) follow();
  }

  let ticking = false;
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; follow(); });
  }, { passive: true });
  window.addEventListener("resize", () => { measure(); follow(); });
  scrolly.addEventListener("change", setMode);

  section.classList.add("is-live");
  open(items[0]);
  setMode();
})();

// OPEN CITY page: the judges. Tapping a card shows that judge's bio in the
// panel under the row. Without this script every bio is listed.
(function () {
  const section = document.querySelector("[data-judges]");
  if (!section) return;
  const cards = Array.from(section.querySelectorAll(".ol-jury__card"));
  const bios = Array.from(section.querySelectorAll(".ol-jury__bio"));
  if (!cards.length || cards.length !== bios.length) return;

  function open(index) {
    cards.forEach((card, i) => {
      card.classList.toggle("is-open", i === index);
      card.querySelector(".ol-jury__tab").setAttribute("aria-expanded", String(i === index));
      bios[i].classList.toggle("is-open", i === index);
    });
  }

  cards.forEach((card, index) => {
    card.querySelector(".ol-jury__tab").addEventListener("click", () => {
      open(index);
      // on a phone the panel can be below the screen: bring it into view
      const box = bios[index].getBoundingClientRect();
      if (box.top > window.innerHeight - 80) {
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        bios[index].scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
      }
    });
  });

  section.classList.add("is-live");
  open(0);
})();
