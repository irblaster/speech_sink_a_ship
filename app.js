const DEFAULT_CONFIG = {
  grid: {
    columns: 8,
    rows: 6
  },
  ships: [
    { name: "Destroyer", size: 2 },
    { name: "Submarine", size: 3 },
    { name: "Cruiser", size: 3 },
    { name: "Battleship", size: 4 }
  ],
  words: [
    "Anchor", "Harbor", "Compass", "Current", "Signal", "Captain", "Deck", "Beacon",
    "Voyage", "Chart", "Mariner", "Tide", "Radar", "Cargo", "Skipper", "Stern",
    "Bow", "Keel", "Mast", "Hull", "Port", "Starboard", "Logbook", "Wave",
    "Sonar", "Gale", "Buoy", "Wharf", "Reef", "Depth", "Island", "Dock",
    "Rudder", "Lantern", "Fleet", "Course", "Storm", "Knot", "Harpoon", "Bridge",
    "Cabin", "Signalman", "Channel", "Lookout", "Sail", "Trawler", "Barge", "Pier"
  ],
  rowColors: ["#f7d8b6", "#b9e4c9", "#b8d9f7", "#f5d3e1", "#fff1a8", "#cfc6f8"]
};

const boardElement = document.getElementById("board");
const statusElement = document.getElementById("status-text");
const newGameButton = document.getElementById("new-game-btn");
const wordListSelect = document.getElementById("word-list-select");

let gameState = null;
let activeConfig = null;
let availableWordLists = [];

function shuffle(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function normalizeConfig(config) {
  const columns = Number(config?.grid?.columns) || DEFAULT_CONFIG.grid.columns;
  const rows = Number(config?.grid?.rows) || DEFAULT_CONFIG.grid.rows;
  const ships = Array.isArray(config?.ships) && config.ships.length > 0
    ? config.ships.filter((ship) => Number(ship.size) > 0)
    : DEFAULT_CONFIG.ships;
  const rowColors = Array.isArray(config?.rowColors) && config.rowColors.length > 0
    ? config.rowColors
    : DEFAULT_CONFIG.rowColors;

  return {
    grid: { columns, rows },
    ships,
    words: DEFAULT_CONFIG.words,
    rowColors
  };
}

function normalizeWordListCatalog(rawCatalog) {
  if (!Array.isArray(rawCatalog)) {
    return [];
  }

  return rawCatalog
    .map((entry, index) => ({
      id: String(entry?.id || `list-${index + 1}`),
      label: String(entry?.label || entry?.id || `Word List ${index + 1}`),
      file: String(entry?.file || "")
    }))
    .filter((entry) => entry.file.length > 0);
}

async function loadConfig() {
  try {
    const response = await fetch("config.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Could not load config.json (${response.status})`);
    }
    const parsed = await response.json();
    return normalizeConfig(parsed);
  } catch (error) {
    console.warn(error);
    statusElement.textContent = "Using fallback configuration.";
    return normalizeConfig(DEFAULT_CONFIG);
  }
}

async function loadWordListCatalog() {
  try {
    const response = await fetch("word_lists/index.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Could not load word list catalog (${response.status})`);
    }

    const parsed = await response.json();
    const catalog = normalizeWordListCatalog(parsed);
    if (catalog.length === 0) {
      throw new Error("No word lists found in catalog.");
    }

    return catalog;
  } catch (error) {
    console.warn(error);
    return [{
      id: "default",
      label: "Default Words",
      file: ""
    }];
  }
}

function populateWordListSelect(catalog) {
  wordListSelect.innerHTML = "";

  for (const list of catalog) {
    const option = document.createElement("option");
    option.value = list.id;
    option.textContent = list.label;
    wordListSelect.appendChild(option);
  }
}

function getSelectedWordList() {
  return availableWordLists.find((list) => list.id === wordListSelect.value) || availableWordLists[0];
}

async function loadWordsFromSelectedList(selectedList) {
  if (!selectedList || !selectedList.file) {
    return DEFAULT_CONFIG.words;
  }

  const response = await fetch(`word_lists/${selectedList.file}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Could not load selected word list (${response.status})`);
  }

  const fileText = await response.text();
  const cleaned = fileText
    .split(/\r?\n/)
    .map((word) => word.trim())
    .filter(Boolean);

  if (cleaned.length === 0) {
    throw new Error("Selected word list is empty.");
  }

  return cleaned;
}

function createCells(config) {
  const totalCells = config.grid.columns * config.grid.rows;
  const repeatedWords = [];

  while (repeatedWords.length < totalCells) {
    repeatedWords.push(...shuffle(config.words));
  }

  return repeatedWords.slice(0, totalCells).map((word, index) => ({
    index,
    row: Math.floor(index / config.grid.columns),
    column: index % config.grid.columns,
    word,
    shipId: null,
    clicked: false,
    hit: false
  }));
}

function getIndex(row, column, columns) {
  return row * columns + column;
}

function toShipSlug(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function canPlaceShip(cells, startRow, startColumn, size, horizontal, rows, columns) {
  if (horizontal && startColumn + size > columns) {
    return false;
  }
  if (!horizontal && startRow + size > rows) {
    return false;
  }

  for (let step = 0; step < size; step += 1) {
    const row = horizontal ? startRow : startRow + step;
    const column = horizontal ? startColumn + step : startColumn;
    const index = getIndex(row, column, columns);
    if (cells[index].shipId !== null) {
      return false;
    }
  }

  return true;
}

function placeShips(config, cells) {
  const ships = config.ships.map((ship, index) => ({
    id: index,
    name: ship.name || `Ship ${index + 1}`,
    size: Number(ship.size),
    hitIndices: new Set(),
    positions: []
  }));

  for (const ship of ships) {
    let placed = false;
    let attempts = 0;

    while (!placed && attempts < 2000) {
      attempts += 1;
      const horizontal = Math.random() < 0.5;
      const startRow = Math.floor(Math.random() * config.grid.rows);
      const startColumn = Math.floor(Math.random() * config.grid.columns);

      if (!canPlaceShip(
        cells,
        startRow,
        startColumn,
        ship.size,
        horizontal,
        config.grid.rows,
        config.grid.columns
      )) {
        continue;
      }

      for (let step = 0; step < ship.size; step += 1) {
        const row = horizontal ? startRow : startRow + step;
        const column = horizontal ? startColumn + step : startColumn;
        const index = getIndex(row, column, config.grid.columns);
        cells[index].shipId = ship.id;
        ship.positions.push(index);
      }

      placed = true;
    }

    if (!placed) {
      throw new Error(`Unable to place ship: ${ship.name}`);
    }
  }

  return ships;
}

function revealSunkShip(ship, cells) {
  const shipCells = ship.positions.map((index) => cells[index]);
  const isHorizontal = shipCells.length < 2 || shipCells[0].row === shipCells[1].row;
  const shipSlug = toShipSlug(ship.name);

  for (let segmentIndex = 0; segmentIndex < ship.positions.length; segmentIndex += 1) {
    const index = ship.positions[segmentIndex];
    const cell = cells[index];
    const button = document.querySelector(`[data-index="${index}"]`);
    if (button) {
      button.classList.remove("hit", "miss");
      button.classList.add("ship-revealed", "locked");
      button.classList.toggle("ship-horizontal", isHorizontal);
      button.classList.toggle("ship-vertical", !isHorizontal);
      button.classList.toggle("ship-single", ship.positions.length === 1);
      button.classList.add(`ship-art-${shipSlug}`);
      button.style.setProperty("--ship-segment-index", String(segmentIndex));
      button.style.setProperty("--ship-segment-count", String(ship.positions.length));
      button.innerHTML = `<span class="ship-tag">${ship.name}</span>`;
    }
  }
}

function getSunkShipsCount() {
  return gameState.ships.filter((ship) => ship.hitIndices.size === ship.size).length;
}

function updateStatus() {
  const totalShips = gameState.ships.length;
  const sunkShips = getSunkShipsCount();
  const remainingShots = gameState.cells.filter((cell) => !cell.clicked).length;

  if (sunkShips === totalShips) {
    statusElement.textContent = `You win! All ${totalShips} ships were sunk.`;
    return;
  }

  statusElement.textContent = `${sunkShips}/${totalShips} ships sunk. ${remainingShots} cells left.`;
}

function handleCellClick(event) {
  const button = event.target.closest("button.cell");
  if (!button || !gameState) {
    return;
  }

  const index = Number(button.dataset.index);
  const cell = gameState.cells[index];

  if (cell.clicked) {
    return;
  }

  cell.clicked = true;

  if (cell.shipId !== null) {
    cell.hit = true;
    button.classList.add("hit", "locked");
    const ship = gameState.ships[cell.shipId];
    ship.hitIndices.add(index);

    if (ship.hitIndices.size === ship.size) {
      revealSunkShip(ship, gameState.cells);
    }
  } else {
    button.classList.add("miss", "locked");
  }

  updateStatus();
}

function createCellButton(cell, rowColor) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cell";
  button.dataset.index = String(cell.index);
  button.style.backgroundColor = rowColor;
  button.textContent = cell.word;
  return button;
}

function renderBoard(config, cells) {
  boardElement.innerHTML = "";
  boardElement.style.gridTemplateColumns = `repeat(${config.grid.columns}, minmax(70px, 1fr))`;

  for (const cell of cells) {
    const rowColor = config.rowColors[cell.row % config.rowColors.length] || "#d5e4f0";
    boardElement.appendChild(createCellButton(cell, rowColor));
  }
}

function startGame(config) {
  const cells = createCells(config);
  const ships = placeShips(config, cells);

  gameState = { config, cells, ships };
  renderBoard(config, cells);
  updateStatus();
}

async function startGameUsingSelectedWordList() {
  const selectedList = getSelectedWordList();
  const selectedLabel = selectedList?.label || "word list";
  statusElement.textContent = `Starting new game with ${selectedLabel}...`;

  try {
    const words = await loadWordsFromSelectedList(selectedList);
    startGame({ ...activeConfig, words });
  } catch (error) {
    console.warn(error);
    statusElement.textContent = "Could not load selected words. Using fallback words.";
    startGame({ ...activeConfig, words: DEFAULT_CONFIG.words });
  }
}

async function initializeGame() {
  activeConfig = await loadConfig();
  availableWordLists = await loadWordListCatalog();
  populateWordListSelect(availableWordLists);
  await startGameUsingSelectedWordList();
}

boardElement.addEventListener("click", handleCellClick);

newGameButton.addEventListener("click", async () => {
  await startGameUsingSelectedWordList();
});

initializeGame();
