const data = window.OSCAR_DATA;

const submissions = data.years.flatMap((year) =>
  year.submissions.map((submission, index) => ({
    ...submission,
    uid: `${submission.oscar_year}-${submission.country.name}-${index}`,
  }))
);

const years = data.years.map((year) => year.oscar_year);
const genres = ["all", ...(data.summary.genres || [])];
let yearIndex = years.length - 1;
let selectedGenre = "all";

const els = {
  prevYear: document.querySelector("#prevYear"),
  nextYear: document.querySelector("#nextYear"),
  yearLabel: document.querySelector("#yearLabel"),
  genreFilter: document.querySelector("#genreFilter"),
  mosaic: document.querySelector("#mosaic"),
  footerLinks: document.querySelector("#footerLinks"),
  modal: document.querySelector("#filmModal"),
  modalContent: document.querySelector("#modalContent"),
  closeModal: document.querySelector("#closeModal"),
};

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function statusLabel(status) {
  return {
    submitted: "National pick",
    shortlisted: "Shortlisted",
    nominated: "Nominated",
    winner: "Winner",
    disqualified: "Disqualified",
    withdrawn: "Withdrawn",
    not_on_final_list: "Final list miss",
  }[status] || status;
}

function placeholderMarkup(submission) {
  return `
    <div class="tile-placeholder">
      <span class="tile-flag">${escapeHtml(submission.country.flag_emoji || "")}</span>
      <strong>${escapeHtml(submission.film.title_original || submission.film.title_en)}</strong>
      <small>${escapeHtml(submission.film.title_en)}</small>
    </div>
  `;
}

function geographicBucket(country) {
  const { lat, lng } = country;
  if (lng < -30) {
    return lat >= 12 ? 0 : 1;
  }
  if (lng < 40 && lat >= 35) {
    return 2;
  }
  if (lng < 55) {
    return 3;
  }
  if (lng < 110) {
    return 4;
  }
  return lat < 10 ? 6 : 5;
}

function projectCountryLayout(items) {
  const unique = new Map();
  for (const item of items) {
    if (!unique.has(item.country.name)) unique.set(item.country.name, item.country);
  }

  const countries = [...unique.values()].filter((country) => Number.isFinite(country.lat) && Number.isFinite(country.lng));
  const ordered = countries.sort(
    (a, b) =>
      geographicBucket(a) - geographicBucket(b) ||
      b.lat - a.lat ||
      a.lng - b.lng ||
      a.name.localeCompare(b.name)
  );

  const rows = Math.ceil(Math.sqrt(ordered.length));
  const cols = Math.ceil(ordered.length / rows);
  const positions = new Map();

  ordered.forEach((country, index) => {
    positions.set(country.name, {
      col: Math.floor(index / rows) + 1,
      row: (index % rows) + 1,
    });
  });

  return {
    positions,
    cols,
    rows,
  };
}

function renderGenreFilter() {
  const counts = new Map();
  for (const submission of submissions) {
    if (!counts.has(submission.oscar_year)) counts.set(submission.oscar_year, new Map());
    const yearCounts = counts.get(submission.oscar_year);
    yearCounts.set("all", (yearCounts.get("all") || 0) + 1);
    for (const genre of submission.gallery.genres || []) {
      yearCounts.set(genre, (yearCounts.get(genre) || 0) + 1);
    }
  }

  const yearCounts = counts.get(years[yearIndex]) || new Map();
  els.genreFilter.innerHTML = genres
    .map((genre) => {
      const count = yearCounts.get(genre) || 0;
      const label = genre === "all" ? `All genres (${count})` : `${escapeHtml(genre)} (${count})`;
      return `<option value="${escapeHtml(genre)}">${label}</option>`;
    })
    .join("");
  els.genreFilter.value = selectedGenre;
}

function filteredYearItems(year) {
  return submissions.filter(
    (submission) =>
      submission.oscar_year === year &&
      (selectedGenre === "all" || submission.gallery.genres.includes(selectedGenre))
  );
}

function tileMarkup(submission, countryLayout) {
  const position = countryLayout.positions.get(submission.country.name);
  const media = submission.gallery.poster_url
    ? `<img src="${submission.gallery.poster_url}" alt="Poster for ${escapeHtml(submission.film.title_en)}" loading="lazy">`
    : placeholderMarkup(submission);
  return `
    <article class="mosaic-tile status-${submission.race_status.result_label}" style="grid-column:${position.col};grid-row:${position.row};" data-open-modal="${submission.uid}" aria-label="${escapeHtml(submission.film.title_en)} from ${escapeHtml(submission.country.name)}">
      <div class="tile-poster">
        <span class="tile-flag" title="${escapeHtml(submission.country.name)}">${escapeHtml(submission.country.flag_emoji || "")}</span>
        ${media}
      </div>
      <div class="tile-caption">
        <p class="tile-status">${escapeHtml(statusLabel(submission.race_status.result_label))}</p>
        <p class="tile-original">${escapeHtml(submission.film.title_original || submission.film.title_en)}</p>
        <p class="tile-english">${escapeHtml(submission.film.title_en)}</p>
      </div>
    </article>
  `;
}

function imdbButton(submission) {
  return submission.film.imdb_url
    ? `<a class="modal-link" href="${submission.film.imdb_url}" target="_blank" rel="noreferrer">IMDb</a>`
    : "";
}

function trailerButton(submission) {
  return submission.gallery.trailer_url
    ? `<a class="modal-link" href="${submission.gallery.trailer_url}" target="_blank" rel="noreferrer">Trailer</a>`
    : "";
}

function stremioButton(submission) {
  const imdbId = submission.film.imdb_id;
  if (!imdbId) return "";
  const stremioId = imdbId.startsWith("tt") ? imdbId.slice(2) : imdbId;
  return `<a class="modal-link" href="https://www.strem.io/s/movie/${stremioId}" target="_blank" rel="noreferrer">Stremio</a>`;
}

function githubLinkMarkup() {
  return '<a href="https://github.com/pmarkun/oscarintheworld" target="_blank" rel="noreferrer">GitHub</a>';
}

function openModal(uid) {
  const submission = submissions.find((item) => item.uid === uid);
  if (!submission) return;
  els.modalContent.innerHTML = `
    <article class="modal-layout status-${submission.race_status.result_label}">
      <div class="modal-poster">
        ${submission.gallery.poster_large_url ? `<img src="${submission.gallery.poster_large_url}" alt="Poster for ${escapeHtml(submission.film.title_en)}">` : placeholderMarkup(submission)}
      </div>
      <div class="modal-copy">
        <p class="modal-country">${escapeHtml(submission.country.flag_emoji || "")} ${escapeHtml(submission.country.name)} · ${submission.oscar_year}</p>
        <h2 class="modal-original-title">${escapeHtml(submission.film.title_original || submission.film.title_en)}</h2>
        <p class="modal-english-title">${escapeHtml(submission.film.title_en)}</p>
        <p class="modal-status">${escapeHtml(statusLabel(submission.race_status.result_label))}</p>
        <p class="modal-genres">${escapeHtml(submission.gallery.genres.join(" · ") || "Genre unavailable")}</p>
        <p class="modal-overview">${escapeHtml(submission.gallery.overview || "No synopsis found for this film yet.")}</p>
        <dl class="modal-meta">
          <div><dt>Director</dt><dd>${escapeHtml(submission.film.director_names.join(", ") || "Unknown")}</dd></div>
          <div><dt>Languages</dt><dd>${escapeHtml(submission.film.languages.join(", ") || "Unknown")}</dd></div>
          <div><dt>Release</dt><dd>${escapeHtml(submission.gallery.release_date || String(submission.film.release_year))}</dd></div>
          <div><dt>Rating</dt><dd>${submission.gallery.vote_average ? escapeHtml(String(submission.gallery.vote_average)) : "Unavailable"}</dd></div>
        </dl>
        <div class="modal-links">
          ${imdbButton(submission)}
          ${stremioButton(submission)}
          ${trailerButton(submission)}
        </div>
      </div>
    </article>
  `;
  els.modal.showModal();
}

function closeModal() {
  els.modal.close();
}

function renderFooter() {
  const links = ['<a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">TMDb</a>', '<a href="https://www.imdb.com/" target="_blank" rel="noreferrer">IMDb</a>'];
  const github = githubLinkMarkup();
  if (github) links.push(github);
  els.footerLinks.innerHTML = links.join("");
}

function render() {
  const year = years[yearIndex];
  const items = filteredYearItems(year);
  const countryLayout = projectCountryLayout(items);
  els.yearLabel.textContent = year;
  els.prevYear.disabled = yearIndex === 0;
  els.nextYear.disabled = yearIndex === years.length - 1;
  renderGenreFilter();
  els.mosaic.style.setProperty("--cols", String(countryLayout.cols));
  els.mosaic.style.setProperty("--rows", String(countryLayout.rows));
  els.mosaic.innerHTML = items
    .filter((submission) => countryLayout.positions.has(submission.country.name))
    .map((submission) => tileMarkup(submission, countryLayout))
    .join("");
}

els.prevYear.addEventListener("click", () => {
  if (yearIndex > 0) {
    yearIndex -= 1;
    render();
  }
});

els.nextYear.addEventListener("click", () => {
  if (yearIndex < years.length - 1) {
    yearIndex += 1;
    render();
  }
});

document.addEventListener("keydown", (event) => {
  if (els.modal.open) {
    if (event.key === "Escape") closeModal();
    return;
  }
  if (event.key === "ArrowLeft" && yearIndex > 0) {
    yearIndex -= 1;
    render();
  }
  if (event.key === "ArrowRight" && yearIndex < years.length - 1) {
    yearIndex += 1;
    render();
  }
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

els.genreFilter.addEventListener("change", (event) => {
  selectedGenre = event.target.value;
  render();
});

renderFooter();
renderGenreFilter();
render();
