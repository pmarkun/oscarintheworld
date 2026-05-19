const data = window.OSCAR_DATA;

const statusOptions = [
  ["all", "All outcomes"],
  ["submitted", "National pick"],
  ["shortlisted", "Shortlisted"],
  ["nominated", "Nominated"],
  ["winner", "Winner"],
  ["disqualified", "Disqualified"],
  ["withdrawn", "Withdrawn"],
  ["not_on_final_list", "Not on final list"],
];

const sortOptions = [
  ["discovery", "Discovery"],
  ["year_desc", "Newest first"],
  ["year_asc", "Oldest first"],
  ["country", "Country A-Z"],
  ["title", "Title A-Z"],
  ["rating", "TMDb rating"],
];

const submissions = data.years.flatMap((year) =>
  year.submissions.map((submission, index) => ({
    ...submission,
    uid: `${submission.oscar_year}-${submission.country.name}-${index}`,
    searchText: [
      submission.country.name,
      submission.film.title_en,
      submission.film.title_original,
      submission.film.director_names.join(" "),
    ]
      .join(" ")
      .toLowerCase(),
  }))
);

const countries = ["all", ...new Set(submissions.map((submission) => submission.country.name))].sort((a, b) =>
  a === "all" ? -1 : b === "all" ? 1 : a.localeCompare(b)
);

const els = {
  year: document.querySelector("#yearFilter"),
  country: document.querySelector("#countryFilter"),
  status: document.querySelector("#statusFilter"),
  sort: document.querySelector("#sortFilter"),
  search: document.querySelector("#searchFilter"),
  hiddenGem: document.querySelector("#hiddenGemFilter"),
  stats: document.querySelector("#stats"),
  spotlight: document.querySelector("#spotlight"),
  resultsMeta: document.querySelector("#resultsMeta"),
  gallery: document.querySelector("#gallery"),
  modal: document.querySelector("#filmModal"),
  modalContent: document.querySelector("#modalContent"),
  closeModal: document.querySelector("#closeModal"),
};

function number(value) {
  return new Intl.NumberFormat("en").format(value);
}

function statusLabel(value) {
  const found = statusOptions.find(([key]) => key === value);
  return found ? found[1] : value;
}

function escapeHtml(value = "") {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function placeholderMarkup(submission) {
  return `
    <div class="poster-placeholder">
      <span class="placeholder-country">${escapeHtml(submission.country.name)}</span>
      <strong>${escapeHtml(submission.film.title_en)}</strong>
      <span>${escapeHtml(submission.film.director_names.join(", ") || "Director unknown")}</span>
    </div>
  `;
}

function imageMarkup(submission) {
  if (submission.gallery.poster_url) {
    return `<img src="${submission.gallery.poster_url}" alt="Poster for ${escapeHtml(submission.film.title_en)}" loading="lazy">`;
  }
  return placeholderMarkup(submission);
}

function imdbButton(submission) {
  return submission.film.imdb_url
    ? `<a class="action-link" href="${submission.film.imdb_url}" target="_blank" rel="noreferrer">IMDb</a>`
    : "";
}

function trailerButton(submission) {
  return submission.gallery.trailer_url
    ? `<a class="action-link" href="${submission.gallery.trailer_url}" target="_blank" rel="noreferrer">Trailer</a>`
    : "";
}

function tmdbButton(submission) {
  return submission.gallery.tmdb_url
    ? `<a class="action-link" href="${submission.gallery.tmdb_url}" target="_blank" rel="noreferrer">TMDb</a>`
    : "";
}

function fillFilters() {
  const years = ["all", ...data.years.map((year) => String(year.oscar_year))];
  els.year.innerHTML = years
    .map((year) => `<option value="${year}">${year === "all" ? "All years" : year}</option>`)
    .join("");

  els.country.innerHTML = countries
    .map((country) => `<option value="${country}">${country === "all" ? "All countries" : country}</option>`)
    .join("");

  els.status.innerHTML = statusOptions.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  els.sort.innerHTML = sortOptions.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
}

function filteredSubmissions() {
  const year = els.year.value;
  const country = els.country.value;
  const status = els.status.value;
  const search = els.search.value.trim().toLowerCase();
  const hiddenGemOnly = els.hiddenGem.checked;

  return submissions.filter((submission) => {
    if (year !== "all" && String(submission.oscar_year) !== year) return false;
    if (country !== "all" && submission.country.name !== country) return false;
    if (status !== "all" && submission.race_status.result_label !== status) return false;
    if (hiddenGemOnly && submission.race_status.result_label !== "submitted") return false;
    if (search && !submission.searchText.includes(search)) return false;
    return true;
  });
}

function compareDiscovery(a, b) {
  const rank = {
    submitted: 0,
    shortlisted: 1,
    nominated: 2,
    winner: 3,
    disqualified: 4,
    withdrawn: 5,
    not_on_final_list: 6,
  };
  return (
    (rank[a.race_status.result_label] ?? 99) - (rank[b.race_status.result_label] ?? 99) ||
    b.oscar_year - a.oscar_year ||
    (b.gallery.vote_average || 0) - (a.gallery.vote_average || 0)
  );
}

function sortSubmissions(items) {
  const sorted = [...items];
  switch (els.sort.value) {
    case "year_desc":
      sorted.sort((a, b) => b.oscar_year - a.oscar_year || a.country.name.localeCompare(b.country.name));
      break;
    case "year_asc":
      sorted.sort((a, b) => a.oscar_year - b.oscar_year || a.country.name.localeCompare(b.country.name));
      break;
    case "country":
      sorted.sort((a, b) => a.country.name.localeCompare(b.country.name) || b.oscar_year - a.oscar_year);
      break;
    case "title":
      sorted.sort((a, b) => a.film.title_en.localeCompare(b.film.title_en) || b.oscar_year - a.oscar_year);
      break;
    case "rating":
      sorted.sort((a, b) => (b.gallery.vote_average || 0) - (a.gallery.vote_average || 0) || compareDiscovery(a, b));
      break;
    default:
      sorted.sort(compareDiscovery);
  }
  return sorted;
}

function renderStats(items) {
  const hiddenGems = items.filter((submission) => submission.race_status.result_label === "submitted").length;
  const posters = items.filter((submission) => submission.gallery.has_poster).length;
  els.stats.innerHTML = `
    <p class="eyebrow">Scope</p>
    <div class="stat-grid">
      <div><strong>${number(items.length)}</strong><span>films in view</span></div>
      <div><strong>${number(hiddenGems)}</strong><span>national picks</span></div>
      <div><strong>${number(posters)}</strong><span>with posters</span></div>
      <div><strong>${number(data.summary.countries)}</strong><span>countries</span></div>
    </div>
  `;
}

function renderSpotlight(items) {
  const candidates = items.filter((submission) => submission.race_status.result_label === "submitted" && submission.gallery.has_poster);
  const pool = candidates.length ? candidates : items;
  const spotlight = pool[Math.floor(Math.random() * pool.length)] || items[0];
  if (!spotlight) {
    els.spotlight.innerHTML = "";
    return;
  }
  const backdrop = spotlight.gallery.backdrop_url
    ? `style="background-image:linear-gradient(180deg, rgba(8,10,14,0.18), rgba(8,10,14,0.92)), url('${spotlight.gallery.backdrop_url}')"`
    : "";
  els.spotlight.innerHTML = `
    <div class="spotlight-backdrop" ${backdrop}></div>
    <div class="spotlight-copy">
      <p class="eyebrow">Spotlight</p>
      <h2>${escapeHtml(spotlight.film.title_en)}</h2>
      <p class="spotlight-meta">${escapeHtml(spotlight.country.name)} · ${spotlight.oscar_year} · ${escapeHtml(statusLabel(spotlight.race_status.result_label))}</p>
      <p class="spotlight-overview">${escapeHtml(spotlight.gallery.overview || "A national submission waiting to be rediscovered.")}</p>
      <div class="spotlight-actions">
        <button class="action-button" type="button" data-open-modal="${spotlight.uid}">Read more</button>
        ${imdbButton(spotlight)}
        ${trailerButton(spotlight)}
      </div>
    </div>
  `;
}

function renderGallery(items) {
  els.resultsMeta.textContent = `${number(items.length)} films across ${number(new Set(items.map((item) => item.country.name)).size)} countries`;
  if (!items.length) {
    els.gallery.innerHTML = '<div class="empty-state">No films match the current filters.</div>';
    return;
  }

  els.gallery.innerHTML = sortSubmissions(items)
    .map(
      (submission) => `
        <article class="gallery-card status-${submission.race_status.result_label}" data-open-modal="${submission.uid}">
          <div class="poster-frame">
            ${imageMarkup(submission)}
            <div class="poster-overlay">
              <span class="status-pill">${escapeHtml(statusLabel(submission.race_status.result_label))}</span>
              <p>${escapeHtml(submission.gallery.overview || "Open for synopsis and links.")}</p>
            </div>
          </div>
          <div class="card-copy">
            <p class="card-country">${escapeHtml(submission.country.name)} · ${submission.oscar_year}</p>
            <h3>${escapeHtml(submission.film.title_en)}</h3>
            <p class="card-original">${escapeHtml(submission.film.title_original)}</p>
            <p class="card-director">${escapeHtml(submission.film.director_names.join(", ") || "Director unknown")}</p>
          </div>
        </article>
      `
    )
    .join("");
}

function openModal(uid) {
  const submission = submissions.find((item) => item.uid === uid);
  if (!submission) return;
  const backdrop = submission.gallery.backdrop_url || submission.gallery.poster_large_url || submission.gallery.poster_url;
  els.modalContent.innerHTML = `
    <article class="modal-layout">
      <div class="modal-poster">
        ${submission.gallery.poster_large_url ? `<img src="${submission.gallery.poster_large_url}" alt="Poster for ${escapeHtml(submission.film.title_en)}">` : placeholderMarkup(submission)}
      </div>
      <div class="modal-copy">
        <div class="modal-hero" ${backdrop ? `style="background-image:linear-gradient(180deg, rgba(8,10,14,0.12), rgba(8,10,14,0.92)), url('${backdrop}')"` : ""}></div>
        <p class="eyebrow">${escapeHtml(submission.country.name)} · ${submission.oscar_year}</p>
        <h2>${escapeHtml(submission.film.title_en)}</h2>
        <p class="modal-original">${escapeHtml(submission.film.title_original)}</p>
        <div class="modal-tags">
          <span class="status-pill">${escapeHtml(statusLabel(submission.race_status.result_label))}</span>
          ${submission.gallery.curation_tags.map((tag) => `<span class="meta-chip">${escapeHtml(tag)}</span>`).join("")}
        </div>
        <p class="modal-overview">${escapeHtml(submission.gallery.overview || "No synopsis found for this film yet.")}</p>
        <dl class="meta-grid">
          <div><dt>Director</dt><dd>${escapeHtml(submission.film.director_names.join(", ") || "Unknown")}</dd></div>
          <div><dt>Languages</dt><dd>${escapeHtml(submission.film.languages.join(", ") || "Unknown")}</dd></div>
          <div><dt>Release</dt><dd>${escapeHtml(submission.gallery.release_date || String(submission.film.release_year))}</dd></div>
          <div><dt>TMDb rating</dt><dd>${submission.gallery.vote_average ? escapeHtml(String(submission.gallery.vote_average)) : "Unavailable"}</dd></div>
        </dl>
        <div class="modal-actions">
          ${imdbButton(submission)}
          ${trailerButton(submission)}
          ${tmdbButton(submission)}
          ${submission.film.wikipedia_title ? `<a class="action-link" href="https://en.wikipedia.org/wiki/${submission.film.wikipedia_title}" target="_blank" rel="noreferrer">Wikipedia</a>` : ""}
        </div>
      </div>
    </article>
  `;
  els.modal.showModal();
}

function closeModal() {
  els.modal.close();
}

function render() {
  const items = filteredSubmissions();
  renderStats(items);
  renderSpotlight(items);
  renderGallery(items);
}

fillFilters();
render();

[els.year, els.country, els.status, els.sort, els.search, els.hiddenGem].forEach((element) => {
  element.addEventListener("input", render);
  element.addEventListener("change", render);
});

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-open-modal]");
  if (!target) return;
  openModal(target.getAttribute("data-open-modal"));
});

els.closeModal.addEventListener("click", closeModal);
els.modal.addEventListener("click", (event) => {
  const rect = els.modal.getBoundingClientRect();
  const inside = rect.top <= event.clientY && event.clientY <= rect.bottom && rect.left <= event.clientX && event.clientX <= rect.right;
  if (!inside) closeModal();
});
