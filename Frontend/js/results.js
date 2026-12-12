(function () {
  function showYear(year) {
    ["2025", "2024", "2023"].forEach((y) => {
      const grid = document.getElementById(`year${y}`);
      if (grid) grid.style.display = y === year ? "grid" : "none";
    });

    document.querySelectorAll(".year-btn").forEach((tab) => {
      if ((tab.dataset.year || tab.textContent.trim()) === year) {
        tab.classList.add("active");
      } else {
        tab.classList.remove("active");
      }
    });
  }

  document.querySelectorAll(".year-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      showYear(btn.dataset.year || btn.textContent.trim());
    });
  });
})();
