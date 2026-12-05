(function () {
  "use strict";

  function isoDate(date) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  document.addEventListener("calendar-select", (event) => {
    const picker = event.target.closest("[data-watched-range]");
    if (!picker) return;
    const { from, to } = event.detail.selected || {};
    const complete = from instanceof Date && to instanceof Date;
    picker.querySelector("[name=range_from]").value = from instanceof Date ? isoDate(from) : "";
    picker.querySelector("[name=range_to]").value = to instanceof Date ? isoDate(to) : "";
    picker.querySelector("[name=range_from]").disabled = !complete;
    picker.querySelector("[name=range_to]").disabled = !complete;
    picker.querySelector("[data-watched-range-apply]").disabled = !complete;
    picker.querySelector("[data-watched-range-label]").textContent = complete
      ? `${from.toLocaleDateString()} – ${to.toLocaleDateString()}`
      : "Choose end date";
  });

  document.addEventListener("rating-change", (event) => {
    const field = event.target.closest("[data-watched-rating]");
    if (!field) return;
    const input = field.querySelector('input[type="hidden"]');
    input.value = event.detail.value.toFixed(1);
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
})();
