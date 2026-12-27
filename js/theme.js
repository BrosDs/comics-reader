// Loaded before the page is drawn, so that the chosen theme does not flash. No choice: the system decides.
const chosenTheme = localStorage.getItem("theme");
if (chosenTheme) document.documentElement.dataset.theme = chosenTheme;
