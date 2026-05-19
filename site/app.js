const data = window.OSCAR_DATA;

const submissions = data.years.flatMap((year) =>
  year.submissions.map((submission, index) => ({
    ...submission,
    uid: `${submission.oscar_year}-${submission.country.name}-${index}`,
  }))
);

const years = data.years.map((year) => year.oscar_year);
let yearIndex = years.length - 1;

const els = {
  prevYear: document.querySelector("#prevYear"),
  nextYear: document.querySelector("#nextYear"),
  yearLabel: document.querySelector("#yearLabel"),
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

function projectCountryLayout(items) {
  const unique = new Map();
  for (const item of items) {
    if (!unique.has(item.country.name)) unique.set(item.country.name, item.country);
  }

  const countries = [...unique.values()].filter((country) => Number.isFinite(country.lat) && Number.isFinite(country.lng));
  const baseCols = 36;
  const baseRows = 18;
  const occupied = new Set();
  const positions = new Map();

  function key(col, row) {
    return `${col}:${row}`;
  }

  function nearestFree(targetCol, targetRow) {
    if (!occupied.has(key(targetCol, targetRow))) return [targetCol, targetRow];
    for (let radius = 1; radius < Math.max(baseCols, baseRows); radius += 1) {
      for (let row = targetRow - radius; row <= targetRow + radius; row += 1) {
        for (let col = targetCol - radius; col <= targetCol + radius; col += 1) {
          if (col < 0 || row < 0 || col >= baseCols || row >= baseRows) continue;
          if (Math.abs(col - targetCol) + Math.abs(row - targetRow) > radius) continue;
          if (!occupied.has(key(col, row))) return [col, row];
        }
      }
    }
    return [targetCol, targetRow];
  }

  countries
    .sort((a, b) => a.lng - b.lng || b.lat - a.lat)
    .forEach((country) => {
      const x = (country.lng + 180) / 360;
      const y = (75 - country.lat) / 140;
      const targetCol = Math.max(0, Math.min(baseCols - 1, Math.round(x * (baseCols - 1))));
      const targetRow = Math.max(0, Math.min(baseRows - 1, Math.round(y * (baseRows - 1))));
      const [col, row] = nearestFree(targetCol, targetRow);
      occupied.add(key(col, row));
      positions.set(country.name, { col, row });
    });

  const usedCols = [...new Set([...positions.values()].map((position) => position.col))].sort((a, b) => a - b);
  const usedRows = [...new Set([...positions.values()].map((position) => position.row))].sort((a, b) => a - b);
  const colMap = new Map(usedCols.map((col, index) => [col, index + 1]));
  const rowMap = new Map(usedRows.map((row, index) => [row, index + 1]));

  for (const [name, position] of positions.entries()) {
    positions.set(name, {
      col: colMap.get(position.col),
      row: rowMap.get(position.row),
    });
  }

  return {
    positions,
    cols: usedCols.length,
    rows: usedRows.length,
  };
}

const countryLayout = projectCountryLayout(submissions);

function yearItems(year) {
  return submissions.filter((submission) => submission.oscar_year === year && countryLayout.positions.has(submission.country.name));
}

function tileMarkup(submission) {
  const position = countryLayout.positions.get(submission.country.name);
  const media = submission.gallery.poster_url
    ? `<img src="${submission.gallery.poster_url}" alt="Poster for ${escapeHtml(submission.film.title_en)}" loading="lazy">`
    : placeholderMarkup(submission);
  return `
    <article
      class="mosaic-tile status-${submission.race_status.result_label}"
      style="grid-column:${position.col};grid-row:${position.row};"
      data-open-modal="${submission.uid}"
      aria-label="${escapeHtml(submission.film.title_en)} from ${escapeHtml(submission.country.name)}"
    >
      <div class="tile-poster">${media}</div>
      <div class="tile-caption">
        <span class="tile-flag" title="${escapeHtml(submission.country.name)}">${escapeHtml(submission.country.flag_emoji || "")}</span>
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

function githubLinkMarkup() {
  return '<span>GitHub remote not configured</span>';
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
        <p class="modal-overview">${escapeHtml(submission.gallery.overview || "No synopsis found for this film yet.")}</p>
        <dl class="modal-meta">
          <div><dt>Director</dt><dd>${escapeHtml(submission.film.director_names.join(", ") || "Unknown")}</dd></div>
          <div><dt>Languages</dt><dd>${escapeHtml(submission.film.languages.join(", ") || "Unknown")}</dd></div>
          <div><dt>Release</dt><dd>${escapeHtml(submission.gallery.release_date || String(submission.film.release_year))}</dd></div>
          <div><dt>Rating</dt><dd>${submission.gallery.vote_average ? escapeHtml(String(submission.gallery.vote_average)) : "Unavailable"}</dd></div>
        </dl>
        <div class="modal-links">
          ${imdbButton(submission)}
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
  const items = yearItems(year);
  els.yearLabel.textContent = year;
  els.prevYear.disabled = yearIndex === 0;
  els.nextYear.disabled = yearIndex === years.length - 1;
  els.mosaic.style.setProperty("--cols", String(countryLayout.cols));
  els.mosaic.style.setProperty("--rows", String(countryLayout.rows));
  els.mosaic.innerHTML = items.map(tileMarkup).join("");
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

renderFooter();
render();
