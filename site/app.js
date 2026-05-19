const data = window.OSCAR_DATA;

const submissions = data.years.flatMap((year) =>
  year.submissions.map((submission) => ({
    ...submission,
    yearSummary: year,
  }))
);

const statusOptions = [
  ["all", "All statuses"],
  ["winner", "Winner"],
  ["nominated", "Nominated"],
  ["shortlisted", "Shortlisted"],
  ["submitted", "Submitted only"],
  ["disqualified", "Disqualified"],
  ["withdrawn", "Withdrawn"],
  ["not_on_final_list", "Not on final list"],
];

const els = {
  year: document.querySelector("#yearFilter"),
  status: document.querySelector("#statusFilter"),
  search: document.querySelector("#searchFilter"),
  review: document.querySelector("#reviewFilter"),
  metrics: document.querySelector("#metrics"),
  timeline: document.querySelector("#timeline"),
  winners: document.querySelector("#winners"),
  resultsMeta: document.querySelector("#resultsMeta"),
  list: document.querySelector("#submissionList"),
};

function number(value) {
  return new Intl.NumberFormat("en").format(value);
}

function titleCase(value) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

function fillFilters() {
  const years = ["all", ...data.years.map((year) => String(year.oscar_year))];
  els.year.innerHTML = years
    .map((year) => `<option value="${year}">${year === "all" ? "All years" : year}</option>`)
    .join("");

  els.status.innerHTML = statusOptions
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join("");
}

function filteredSubmissions() {
  const year = els.year.value;
  const status = els.status.value;
  const search = els.search.value.trim().toLowerCase();
  const reviewOnly = els.review.checked;

  return submissions.filter((submission) => {
    if (year !== "all" && String(submission.oscar_year) !== year) {
      return false;
    }
    if (status !== "all" && submission.race_status.result_label !== status) {
      return false;
    }
    if (reviewOnly && !submission.data_quality.needs_manual_review) {
      return false;
    }
    if (!search) {
      return true;
    }

    const haystack = [
      submission.country.name,
      submission.film.title_en,
      submission.film.title_original,
      submission.film.director_names.join(" "),
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(search);
  });
}

function renderMetrics(items) {
  const winners = items.filter((item) => item.race_status.winner).length;
  const nominees = items.filter((item) => item.race_status.nominated).length;
  const withImdb = items.filter((item) => item.film.imdb_id).length;
  const review = items.filter((item) => item.data_quality.needs_manual_review).length;

  const metrics = [
    [number(items.length), "Visible submissions"],
    [number(winners), "Winners in view"],
    [number(nominees), "Nominees in view"],
    [number(withImdb), `IMDb matched (${number(review)} review)`],
  ];

  els.metrics.innerHTML = metrics
    .map(
      ([value, label]) => `
        <article class="panel metric">
          <span class="metric-label">${label}</span>
          <strong class="metric-value">${value}</strong>
        </article>
      `
    )
    .join("");
}

function renderTimeline() {
  const max = Math.max(...data.years.map((year) => year.submissions.length));
  els.timeline.innerHTML = data.years
    .map((year) => {
      const width = `${(year.submissions.length / max) * 100}%`;
      return `
        <div class="timeline-row">
          <span class="timeline-year">${year.oscar_year}</span>
          <div class="timeline-bar"><span style="width:${width}"></span></div>
          <span class="timeline-count">${number(year.submissions.length)}</span>
        </div>
      `;
    })
    .join("");
}

function renderWinners() {
  const winners = data.years
    .map((year) => year.submissions.find((submission) => submission.race_status.winner))
    .filter(Boolean);

  els.winners.innerHTML = winners
    .map(
      (submission) => `
        <article class="winner-card">
          <p class="winner-year">${submission.oscar_year}</p>
          <p class="winner-film">${submission.film.title_en}</p>
          <p class="winner-country">${submission.country.name} · ${submission.film.director_names.join(", ")}</p>
        </article>
      `
    )
    .join("");
}

function renderList(items) {
  els.resultsMeta.textContent = `${number(items.length)} submissions shown`;

  if (!items.length) {
    els.list.innerHTML = '<div class="empty">No submissions match the current filters.</div>';
    return;
  }

  els.list.innerHTML = items
    .slice()
    .sort((a, b) => b.oscar_year - a.oscar_year || a.country.name.localeCompare(b.country.name))
    .map((submission) => {
      const imdbLink = submission.film.imdb_url
        ? `<a href="${submission.film.imdb_url}" target="_blank" rel="noreferrer">IMDb</a>`
        : "";
      const wikiLink = submission.film.wikipedia_title
        ? `<a href="https://en.wikipedia.org/wiki/${submission.film.wikipedia_title}" target="_blank" rel="noreferrer">Wikipedia</a>`
        : "";

      return `
        <article class="submission-card">
          <div class="submission-top">
            <div>
              <p class="submission-title">${submission.film.title_en}</p>
              <p class="submission-original">${submission.film.title_original} · ${submission.country.name} · ${submission.oscar_year}</p>
            </div>
            <span class="chip status-${submission.race_status.result_label}">${titleCase(
              submission.race_status.result_label
            )}</span>
          </div>
          <div class="submission-meta">
            <span class="chip">${submission.film.director_names.join(", ") || "Unknown director"}</span>
            <span class="chip">${submission.film.languages.join(", ") || "Unknown language"}</span>
            <span class="chip">Film year ${submission.film.release_year}</span>
            ${submission.data_quality.needs_manual_review ? '<span class="chip review">Needs review</span>' : ""}
          </div>
          <div class="submission-links">
            ${imdbLink}
            ${wikiLink}
          </div>
        </article>
      `;
    })
    .join("");
}

function render() {
  const items = filteredSubmissions();
  renderMetrics(items);
  renderList(items);
}

fillFilters();
renderTimeline();
renderWinners();
render();

[els.year, els.status, els.search, els.review].forEach((element) => {
  element.addEventListener("input", render);
  element.addEventListener("change", render);
});
