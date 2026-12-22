const state = {
  seconds: 600,
  clockStartedAt: 0,
  clockStarted: false,
  hintsUsed: 0,
  discoveredKey: false,
  deskOpen: false,
  chartRevealed: false,
  cabinetOpen: false,
  cipherStudied: false,
  codeSolved: false,
  exited: false,
  timedOut: false,
  selectedItem: '',
  dial: [0, 0, 0],
  keypad: '',
};

const RULES = window.MeridianPuzzleRules;
const CHART_BEARINGS = Object.freeze([4, 8, 2]);
const room = document.querySelector('#room');
const inventory = document.querySelector('#items');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modalContent');
const backdrop = document.querySelector('#modalBackdrop');
const toast = document.querySelector('#roomToast');
const chartReveal = document.querySelector('#chartReveal');
const hintButton = document.querySelector('#hintButton');
const timer = document.querySelector('#timer');
const roomStatus = document.querySelector('#roomStatus');
const itemCount = document.querySelector('#itemCount');
const modalClose = document.querySelector('#closeModal');
const itemLabels = {
  'brass-key': { title: 'Shelf key', detail: 'A small key with a sunburst bow.', icon: 'key' },
  lens: { title: 'Brass lens', detail: 'A pocket lens in a velvet sleeve.', icon: 'lens' },
  'orbit-token': { title: 'Orbit token', detail: 'Three incised arrows on a brass disc.', icon: 'token' },
  'cabinet-key': { title: 'Cabinet key', detail: 'A long key, still warm from the lock.', icon: 'key' },
};
const itemOrder = ['brass-key', 'lens', 'orbit-token', 'cabinet-key'];
let inventoryItems = [];
let returnFocus = null;
let clockInterval = null;
let hintInterval = null;
let toastTimeout = null;

const icons = {
  key: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="15" cy="18" r="8" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="15" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M22 23 41 42m-8-11 5-5m-11 0 5-5" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>',
  lens: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="21" cy="19" r="13" fill="#3d7c7b" fill-opacity=".35" stroke="currentColor" stroke-width="3"/><circle cx="21" cy="19" r="8" fill="none" stroke="#a8ddd0" stroke-opacity=".8"/><path d="m30 29 11 12" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="m13 17 5-5" stroke="#fff0c4" stroke-width="2" stroke-linecap="round"/></svg>',
  token: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="18" fill="#173e45" stroke="currentColor" stroke-width="2.5"/><circle cx="24" cy="24" r="12" fill="none" stroke="currentColor" stroke-opacity=".55"/><path d="M23 7c10 0 18 8 18 18m0 0-5-5m5 5 4-5M25 41C15 41 7 33 7 23m0 0 5 5m-5-5-4 5" fill="none" stroke="#f1d99b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><path d="m21 22 3-5 3 5v8l-3 3-3-3z" fill="#e0bd74" fill-opacity=".8"/></svg>',
};

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function isTerminal() {
  return state.exited || state.timedOut;
}

function failGame() {
  if (isTerminal()) return;
  state.timedOut = true;
  state.seconds = 0;
  state.selectedItem = '';
  renderInventory();
  window.clearInterval(clockInterval);
  window.clearInterval(hintInterval);
  clockInterval = null;
  hintInterval = null;
  timer.textContent = '0:00';
  timer.setAttribute('aria-label', 'Time expired');
  roomStatus.textContent = 'THE WATCH HAS ENDED';
  updateHintAvailability();
  room.querySelectorAll('.hotspot').forEach((button) => { button.disabled = true; });
  inventory.querySelectorAll('[data-item]').forEach((button) => { button.disabled = true; });
  hintButton.disabled = true;
  modalClose.hidden = true;
  toast.classList.remove('visible');
  showModal(`
    <p class="eyebrow">THE WATCH HAS ENDED</p>
    <h2>The sky has gone dark</h2>
    <p>The observatory clock has run out. The room remains here if you wish to begin again.</p>
    <button class="modal-action" data-action="restart">RETURN TO MIDNIGHT</button>
  `, '[data-action="restart"]', true);
  modalContent.querySelector('[data-action="restart"]').addEventListener('click', () => window.location.reload());
}

function updateClock() {
  if (!state.clockStarted || isTerminal()) return;
  const elapsed = Math.floor((Date.now() - state.clockStartedAt) / 1000);
  state.seconds = Math.max(0, 600 - elapsed);
  timer.textContent = formatTime(state.seconds);
  timer.setAttribute('aria-label', `${Math.floor(state.seconds / 60)} minutes ${state.seconds % 60} seconds remaining`);
  if (state.seconds === 0) {
    failGame();
    return;
  }
  updateHintAvailability();
}

function beginClock() {
  if (state.clockStarted || isTerminal()) return;
  state.clockStarted = true;
  state.clockStartedAt = Date.now();
  clockInterval = window.setInterval(updateClock, 250);
  hintInterval = window.setInterval(updateHintAvailability, 1000);
}

function showToast(message) {
  if (modal.classList.contains('open')) return;
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove('visible'), 2600);
}

function showModal(markup, focusSelector = null, allowTerminal = false) {
  if (isTerminal() && !allowTerminal) return;
  returnFocus = document.activeElement;
  toast.classList.remove('visible');
  window.clearTimeout(toastTimeout);
  modalContent.innerHTML = markup;
  const heading = modalContent.querySelector('h2');
  const description = modalContent.querySelector('p:not(.eyebrow)');
  if (heading) heading.id = 'modalTitle';
  if (description) description.id = 'modalBody';
  modal.classList.add('open');
  backdrop.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  backdrop.setAttribute('aria-hidden', 'false');
  modalClose.hidden = state.timedOut;
  window.requestAnimationFrame(() => (focusSelector ? modalContent.querySelector(focusSelector) : modal).focus());
}

function closeModal() {
  updateClock();
  if (state.timedOut || !modal.classList.contains('open')) return;
  modal.classList.remove('open');
  backdrop.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  backdrop.setAttribute('aria-hidden', 'true');
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus();
  returnFocus = null;
}

function addItem(id) {
  if (!inventoryItems.includes(id)) inventoryItems.push(id);
  renderInventory();
  showToast(`${itemLabels[id].title.toUpperCase()} ADDED TO FIELD KIT`);
}

function removeItem(id) {
  inventoryItems = inventoryItems.filter((item) => item !== id);
  if (state.selectedItem === id) state.selectedItem = '';
  renderInventory();
}

function selectItem(id) {
  updateClock();
  if (isTerminal()) return;
  state.selectedItem = state.selectedItem === id ? '' : id;
  renderInventory();
  inventory.querySelector(`[data-item="${id}"]`)?.focus();
  if (state.selectedItem) {
    showToast(`${itemLabels[id].title.toUpperCase()} SELECTED · CHOOSE WHAT TO USE IT ON`);
  } else {
    toast.classList.remove('visible');
    window.clearTimeout(toastTimeout);
  }
}

function renderInventory() {
  const visible = itemOrder.filter((id) => inventoryItems.includes(id));
  itemCount.textContent = `${visible.length} OBJECT${visible.length === 1 ? '' : 'S'}`;
  if (visible.length === 0) {
    inventory.innerHTML = '<p class="inventory-empty">Your pockets are empty.</p>';
    return;
  }
  inventory.innerHTML = visible.map((id) => {
    const item = itemLabels[id];
    const selected = state.selectedItem === id;
    const used = (id === 'brass-key' && state.deskOpen) || (id === 'lens' && state.chartRevealed) ||
      (id === 'orbit-token' && state.cipherStudied) || (id === 'cabinet-key' && state.exited);
    return `<button class="item-card${selected ? ' selected' : ''}${used ? ' used' : ''}" type="button" data-item="${id}" aria-pressed="${selected}" aria-label="${item.title}${used ? ', used' : ''}">
      <span class="item-icon">${icons[item.icon]}</span>
      <span class="item-name"><strong>${item.title}</strong><small>${used ? 'INSCRIBED IN YOUR NOTES' : item.detail}</small></span>
    </button>`;
  }).join('');
  inventory.querySelectorAll('[data-item]').forEach((button) => {
    button.addEventListener('click', () => selectItem(button.dataset.item));
  });
}

function startObjectAction() {
  if (isTerminal()) return false;
  beginClock();
  updateClock();
  if (isTerminal()) return false;
  return true;
}

function inspectShelf() {
  if (!startObjectAction()) return;
  if (state.discoveredKey) {
    showModal('<p class="eyebrow">THE TELESCOPE SHELF</p><h2>Its place is empty</h2><p>The books smell of rain and old cedar. A worn crescent in the brass cradle shows where the little key rested.</p>');
    return;
  }
  state.discoveredKey = true;
  room.classList.add('key-discovered');
  addItem('brass-key');
  showModal(`
    <p class="eyebrow">A GLINT IN THE BRASS</p>
    <h2>Key in plain sight</h2>
    <p>Between a telescope tube and its cradle, a sunburst key catches the lamp light. It had been resting here all along, almost part of the instrument.</p>
    <div class="modal-note">A fine Roman numeral <strong>IV</strong> is stamped into its bow.</div>
    <button class="modal-action" data-close>TAKE THE KEY</button>
  `);
  modalContent.querySelector('[data-close]').addEventListener('click', closeModal);
}

function inspectDesk() {
  if (!startObjectAction()) return;
  if (state.selectedItem === 'brass-key' && inventoryItems.includes('brass-key')) {
    state.deskOpen = true;
    removeItem('brass-key');
    addItem('lens');
    showModal(`
      <p class="eyebrow">DRAWER IV · UNLOCKED</p>
      <h2>A lens for the small print</h2>
      <p>The key turns cleanly. In the drawer, a brass reading lens rests on the keeper's pencilled note: “The chart is true, but only to a patient eye.”</p>
      <div class="modal-note">The lens is now in your field kit. Select it, then examine the celestial chart.</div>
    `);
    roomStatus.textContent = 'THE CHART AWAITS';
    return;
  }
  if (state.deskOpen) {
    showModal('<p class="eyebrow">DRAWER IV</p><h2>Empty, but for dust</h2><p>The little reading lens has been taken from its velvet rest.</p>');
    return;
  }
  showModal(`
    <p class="eyebrow">A SMALL LOCK · ROMAN IV</p>
    <h2>The writing desk</h2>
    <p>The drawer is held by an old brass lock. Its worn keyway has a small sunburst engraved above it.</p>
    <div class="modal-note">Try an object from your field kit here.</div>
  `);
}

function inspectChart() {
  if (!startObjectAction()) return;
  if (state.selectedItem === 'lens' && inventoryItems.includes('lens')) {
    state.chartRevealed = true;
    state.selectedItem = '';
    chartReveal.innerHTML = `
      <span class="revealed-star star-a">4</span>
      <span class="revealed-star star-b">8</span>
      <span class="revealed-star star-c">2</span>
      <span class="chart-order">FOLLOW THE GOLD THREAD</span>
    `;
    chartReveal.setAttribute('aria-hidden', 'false');
    room.classList.add('chart-revealed');
    renderInventory();
    roomStatus.textContent = 'THREE BEARINGS FOUND';
    showModal(`
      <p class="eyebrow">THE BRASS LENS FINDS THE GOLD THREAD</p>
      <h2>The meridian constellation</h2>
      <p>Ink invisible to the naked eye glows between three plotted stars. Read the marked bearings along the gold thread, from the tail of the arrow to its head:</p>
      <div class="puzzle-equation"><span class="equation-chip">4</span><span>→</span><span class="equation-chip">8</span><span>→</span><span class="equation-chip">2</span></div>
      <div class="modal-note">Three brass wheels wait in the cabinet below the chart.</div>
      <button class="modal-action" data-close>KEEP THE BEARINGS</button>
    `);
    modalContent.querySelector('[data-close]').addEventListener('click', closeModal);
    return;
  }
  showModal(state.chartRevealed
    ? '<p class="eyebrow">CELESTIAL CHART</p><h2>The gold thread holds</h2><p>The marked stars trace a sequence. Their path starts at the tail of the arrow and ends at its point.</p>'
    : '<p class="eyebrow">CELESTIAL CHART</p><h2>Fine lines, finer ink</h2><p>A gold thread joins several stars. Along its edge, delicate marks have faded into the parchment; the writing is too small to read by lamplight.</p><div class="modal-note">Perhaps an instrument from the desk could bring the faint ink into focus.</div>');
}

function inspectLamp() {
  if (!startObjectAction()) return;
  showModal(`
    <p class="eyebrow">THE KEEPER'S LAMP</p>
    <h2>Amber against the rain</h2>
    <p>The wick still burns. Warm light gathers over the desk and across the floor; beyond the tall glass, the city's lamps tremble in the rain.</p>
    <div class="modal-note">Some writing seems made for a narrower beam.</div>
  `);
}

function inspectCabinet() {
  if (!startObjectAction()) return;
  if (state.cabinetOpen) {
    showModal('<p class="eyebrow">MERIDIAN CABINET</p><h2>The glass door stands open</h2><p>The three wheels have settled into their star bearings. An orbit token and a long brass key are gone from their velvet mounts.</p>');
    return;
  }
  if (!state.chartRevealed) {
    showModal(`
      <p class="eyebrow">THREE BRASS WHEELS</p>
      <h2>The meridian cabinet</h2>
      <p>Behind curved glass, a token and a long key hang above three numbered wheels. The etched arrow begins at the left wheel.</p>
      <div class="modal-note">A three-part bearing is needed to align the wheels. The star chart may hold it.</div>
    `);
    return;
  }
  openDial();
}

function orbitDiagramMarkup() {
  return `
    <div class="token-rule-art" role="img" aria-label="Three stations in a clockwise loop and a separate plus-one wheel mark.">
      <svg viewBox="0 0 240 108" aria-hidden="true">
        <defs><marker id="tokenArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#f0d28b"/></marker></defs>
        <path d="M68 31a44 34 0 0 1 86 0M156 37a44 34 0 0 1-42 47M105 84a44 34 0 0 1-43-47" fill="none" stroke="#d7b76f" stroke-width="2.5" marker-end="url(#tokenArrow)"/>
        <circle cx="63" cy="27" r="13" fill="#102c34" stroke="#f0d28b" stroke-width="2"/>
        <circle cx="159" cy="27" r="13" fill="#102c34" stroke="#f0d28b" stroke-width="2"/>
        <circle cx="111" cy="85" r="13" fill="#102c34" stroke="#f0d28b" stroke-width="2"/>
        <text x="63" y="31" text-anchor="middle" fill="#f8e7bd" font-size="10">I</text>
        <text x="159" y="31" text-anchor="middle" fill="#f8e7bd" font-size="10">II</text>
        <text x="111" y="89" text-anchor="middle" fill="#f8e7bd" font-size="10">III</text>
        <circle cx="213" cy="53" r="20" fill="#102932" stroke="#d7b76f" stroke-width="2"/>
        <path d="M213 39v14l8 4" fill="none" stroke="#f5dfa5" stroke-width="2.3" stroke-linecap="round"/>
        <text x="213" y="87" text-anchor="middle" fill="#f0d28b" font-family="Trebuchet MS,sans-serif" font-size="9">+1 TICK</text>
        <text x="111" y="107" text-anchor="middle" fill="#c2cbbc" font-family="Trebuchet MS,sans-serif" font-size="8" letter-spacing="1">CLOCKWISE · THEN ADVANCE</text>
      </svg>
    </div>
  `;
}

function openDial() {
  showModal(`
    <p class="eyebrow">THREE WHEELS · LEFT TO RIGHT</p>
    <h2>Align the meridian</h2>
    <p>Set the wheels to the three bearings revealed by the lens. Follow the gold-thread order.</p>
    <div class="dial" aria-label="Three-wheel meridian dial">
      ${state.dial.map((value, index) => `
        <div class="dial-column" data-wheel="${index}">
          <span class="dial-label">${['WEST', 'ZENITH', 'EAST'][index]}</span>
          <button type="button" data-step="up" aria-label="Increase ${['west', 'zenith', 'east'][index]} wheel">▲</button>
          <output aria-live="polite">${value}</output>
          <button type="button" data-step="down" aria-label="Decrease ${['west', 'zenith', 'east'][index]} wheel">▼</button>
        </div>`).join('')}
    </div>
    <p class="feedback" id="dialFeedback" aria-live="polite"></p>
    <button class="modal-action" id="alignDial">ALIGN THE MERIDIAN</button>
  `, '[data-step="up"]');
  modalContent.querySelectorAll('.dial-column').forEach((column) => {
    const index = Number(column.dataset.wheel);
    column.querySelector('[data-step="up"]').addEventListener('click', () => stepDial(index, 1));
    column.querySelector('[data-step="down"]').addEventListener('click', () => stepDial(index, -1));
  });
  modalContent.querySelector('#alignDial').addEventListener('click', solveDial);
}

function stepDial(index, amount) {
  updateClock();
  if (isTerminal()) return;
  state.dial[index] = (state.dial[index] + amount + 10) % 10;
  const column = modalContent.querySelector(`[data-wheel="${index}"]`);
  column.querySelector('output').textContent = state.dial[index];
}

function solveDial() {
  updateClock();
  if (isTerminal()) return;
  if (!RULES.validateCabinetDial(state.dial, CHART_BEARINGS)) {
    modalContent.querySelector('#dialFeedback').textContent = 'The wheels resist. Check the star bearings again.';
    showToast('THE GOLD THREAD HAS THREE BEARINGS');
    return;
  }
  state.cabinetOpen = true;
  room.classList.add('cabinet-open');
  addItem('orbit-token');
  addItem('cabinet-key');
  roomStatus.textContent = 'THE CABINET RELEASED';
  showModal(`
    <p class="eyebrow">THE LOCK GIVES WAY</p>
    <h2>Two objects, one new clue</h2>
    <p>The wheels click into place. A brass orbit token drops into your palm beside the cabinet key.</p>
    <div class="modal-note">The token is engraved with a careful instruction. Select it, then examine the exit.</div>
    <button class="modal-action" data-close>TAKE BOTH OBJECTS</button>
  `);
  modalContent.querySelector('[data-close]').addEventListener('click', closeModal);
  showToast('THE MERIDIAN CABINET HAS OPENED');
}

function inspectDoor() {
  if (!startObjectAction()) return;
  if (state.selectedItem === 'orbit-token' && inventoryItems.includes('orbit-token')) {
    state.cipherStudied = true;
    state.selectedItem = '';
    renderInventory();
    roomStatus.textContent = 'THE TOKEN REVEALED ITS RULE';
    showModal(`
      <p class="eyebrow">THE CABINET TOKEN · A TRANSFER DIAGRAM</p>
      <h2>Carry the orbit onward</h2>
      <p>The small orbit turns clockwise: carry the first bearing to the end of the reading order. Then advance every bearing one tick on its wheel. Keep the chart's gold-thread direction.</p>
      ${orbitDiagramMarkup()}
      <div class="modal-note">The keypad reads the transformed bearings in order. No bearing is skipped; the first moves to the last place.</div>
      <button class="modal-action" id="openCipher">TRY THE EXIT</button>
    `);
    modalContent.querySelector('#openCipher').addEventListener('click', showKeypad);
    return;
  }
  if (!state.cabinetOpen) {
    showModal(`
      <p class="eyebrow">THE OBSERVATORY DOOR</p>
      <h2>Two safeguards</h2>
      <p>A brass keypad sits beside an old-fashioned key turn. Both mechanisms are still engaged.</p>
      <div class="modal-note">The cabinet has not released the key or its token yet.</div>
    `);
    return;
  }
  if (!state.cipherStudied) {
    showModal(`
      <p class="eyebrow">A KEY TURN AND THREE DIGITS</p>
      <h2>The exit stays locked</h2>
      <p>The keypad is wired to the meridian mechanism. The cabinet's token may explain how the door's digits differ from the chart.</p>
      <div class="modal-note">Select the orbit token in your field kit, then inspect the exit again.</div>
    `);
    return;
  }
  showKeypad();
}

function showKeypad() {
  if (isTerminal()) return;
  if (!state.codeSolved) state.keypad = '';
  showModal(`
    <p class="eyebrow">EXIT CIPHER · THREE DIGITS</p>
    <h2>Turn the night forward</h2>
    <p>Rotate the chart's gold-thread order with the token, then advance each bearing one tick.</p>
    ${orbitDiagramMarkup()}
    <div class="code-display" id="codeDisplay" role="status" tabindex="0" aria-live="polite" aria-label="No digits entered">— — —</div>
    <div class="keypad-grid" aria-label="Exit keypad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'clear', 0, 'enter'].map((key) => {
        const isUtility = typeof key === 'string';
        const label = key === 'clear' ? 'CLEAR' : key === 'enter' ? 'ENTER' : key;
        return `<button type="button" class="keypad-key${isUtility ? ' utility' : ''}" data-key="${key}" aria-label="${isUtility ? label : `Digit ${key}`}">${label}</button>`;
      }).join('')}
    </div>
    <p class="feedback" id="keyFeedback" aria-live="polite">Use the buttons or your number keys, then press Enter.</p>
    <div id="turnKeySlot"></div>
  `, '#codeDisplay');
  modalContent.querySelectorAll('[data-key]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.key;
      if (key === 'clear') clearKeypad();
      else if (key === 'enter') submitCipher();
      else enterDigit(key);
    });
  });
  updateCodeDisplay();
  if (state.codeSolved) restoreSolvedKeypad();
}

function restoreSolvedKeypad() {
  modalContent.querySelectorAll('[data-key]').forEach((button) => { button.disabled = true; });
  modalContent.querySelector('#keyFeedback').textContent = 'Cipher accepted. Now turn the cabinet key.';
  const slot = modalContent.querySelector('#turnKeySlot');
  slot.innerHTML = '<button class="modal-action" id="turnKey">INSERT KEY &amp; TURN</button>';
  slot.querySelector('#turnKey').addEventListener('click', winGame);
}

function updateCodeDisplay() {
  const display = modalContent.querySelector('#codeDisplay');
  if (!display) return;
  display.textContent = state.keypad.split('').join(' ') || '— — —';
  display.setAttribute('aria-label', state.keypad ? `Entered digits ${state.keypad.split('').join(' ')}` : 'No digits entered');
}

function enterDigit(digit) {
  updateClock();
  if (isTerminal() || !modal.classList.contains('open') || !modalContent.querySelector('#codeDisplay') || state.codeSolved) return;
  if (state.keypad.length >= 3) return;
  state.keypad += digit;
  updateCodeDisplay();
  const feedback = modalContent.querySelector('#keyFeedback');
  if (feedback) feedback.textContent = `${state.keypad.length} of 3 pins entered · press Enter when ready.`;
}

function clearKeypad() {
  updateClock();
  if (isTerminal() || state.codeSolved) return;
  state.keypad = '';
  updateCodeDisplay();
  const feedback = modalContent.querySelector('#keyFeedback');
  if (feedback) feedback.textContent = 'Entry cleared.';
}

function submitCipher() {
  updateClock();
  if (isTerminal() || !modal.classList.contains('open') || !modalContent.querySelector('#codeDisplay') || state.codeSolved) return;
  const result = RULES.validateExitCode({
    entered: state.keypad,
    bearings: CHART_BEARINGS,
    hasOrbitToken: state.cipherStudied,
    hasCabinetKey: inventoryItems.includes('cabinet-key'),
  });
  if (result === 'wrong') {
    modalContent.querySelector('#keyFeedback').textContent = state.keypad.length < 3
      ? 'Enter all three marks before submitting.'
      : 'The pins do not align. Rotate the order before advancing the bearings.';
    if (state.keypad.length === 3) showToast('THE EXIT CIPHER DID NOT ALIGN');
    return;
  }
  if (result === 'missing-key') {
    modalContent.querySelector('#keyFeedback').textContent = 'Cipher accepted. The brass key is still missing.';
    return;
  }
  if (result === 'missing-token') {
    modalContent.querySelector('#keyFeedback').textContent = 'Study the orbit token before setting the cipher.';
    return;
  }
  if (result === 'incomplete') {
    modalContent.querySelector('#keyFeedback').textContent = 'Enter all three marks before submitting.';
    return;
  }
  if (result !== 'open') {
    modalContent.querySelector('#keyFeedback').textContent = 'The chart bearings need another look.';
    return;
  }
  state.codeSolved = true;
  restoreSolvedKeypad();
  modalContent.querySelector('#turnKey').focus();
  roomStatus.textContent = 'THE EXIT CIPHER IS TRUE';
}

function winGame() {
  updateClock();
  if (isTerminal() || !state.codeSolved || !inventoryItems.includes('cabinet-key')) return;
  state.exited = true;
  window.clearInterval(clockInterval);
  window.clearInterval(hintInterval);
  clockInterval = null;
  hintInterval = null;
  state.selectedItem = '';
  chartReveal.innerHTML = '';
  chartReveal.setAttribute('aria-hidden', 'true');
  room.classList.remove('chart-revealed');
  room.classList.add('victorious');
  roomStatus.textContent = 'THE DOOR IS OPEN';
  document.querySelector('#victoryRibbon').classList.add('visible');
  document.querySelector('#victoryRibbon').setAttribute('aria-hidden', 'false');
  showToast('THE KEY TURNS · DAWN BREAKS OVER THE CITY');
  renderInventory();
  room.querySelectorAll('.hotspot').forEach((button) => { button.disabled = true; });
  inventory.querySelectorAll('[data-item]').forEach((button) => { button.disabled = true; });
  hintButton.disabled = true;
  updateHintAvailability();
  closeModal();
  document.querySelector('#dismissVictory').focus();
}

function inspectRug() {
  if (!startObjectAction()) return;
  showModal(`
    <p class="eyebrow">THE PERSIAN RUG</p>
    <h2>A compass rose</h2>
    <p>Rain-dark wool embroidered with a compass rose and the faintest silver thread. The north point faces the keeper's telescope.</p>
    <div class="modal-note">The room's instruments may be worth examining closely.</div>
  `);
}

function hintForStage() {
  if (!state.discoveredKey) return 'A little glint is caught in the brass telescope cradle. Look carefully along the shelf.';
  if (!state.deskOpen) return 'The sunburst key from the shelf fits the small lock on Drawer IV.';
  if (!state.chartRevealed) return 'Select the brass lens in your kit, then use it on the large celestial chart.';
  if (!state.cabinetOpen) return 'Read the stars along the chart’s gold thread and set the three cabinet wheels left to right.';
  if (!state.cipherStudied) return 'Select the orbit token, then inspect the exit. Its loop and single tick mark describe two separate movements.';
  if (!state.codeSolved) return 'Follow the token’s clockwise loop to rotate the reading order first; then move each bearing one tick. The first chart mark finishes last.';
  return 'The code is set. The cabinet key turns the old-fashioned lock beside the keypad.';
}

function updateHintAvailability() {
  const elapsed = state.clockStarted ? Math.floor((Date.now() - state.clockStartedAt) / 1000) : 0;
  const delay = 40;
  const available = elapsed >= delay && state.hintsUsed < 3 && !isTerminal();
  hintButton.disabled = !available;
  document.querySelector('#hintCount').textContent = `${Math.max(0, 3 - state.hintsUsed)} REMAIN`;
  const hintCopy = document.querySelector('#hintCopy');
  if (state.timedOut) hintCopy.textContent = 'The watch has ended.';
  else if (state.exited) hintCopy.textContent = 'The door is open. Dawn is waiting.';
  else if (state.hintsUsed >= 3) hintCopy.textContent = 'The keeper has no further notes.';
  else if (!state.clockStarted) hintCopy.textContent = 'A note becomes available after a little searching.';
  else if (!available) hintCopy.textContent = `The ink is developing · ${delay - elapsed}s until a hint.`;
  else hintCopy.textContent = 'A fresh note from the keeper is ready.';
}

hintButton.addEventListener('click', () => {
  updateClock();
  const elapsed = state.clockStarted ? Math.floor((Date.now() - state.clockStartedAt) / 1000) : 0;
  if (elapsed < 40 || state.hintsUsed >= 3 || isTerminal()) return;
  state.hintsUsed += 1;
  updateHintAvailability();
  showModal(`<p class="eyebrow">KEEPER'S NOTE · ${3 - state.hintsUsed} LEFT</p><h2>Written in the margin</h2><p>${hintForStage()}</p>`);
});

document.querySelector('[data-action="shelf"]').addEventListener('click', inspectShelf);
document.querySelector('[data-action="desk"]').addEventListener('click', inspectDesk);
document.querySelector('[data-action="chart"]').addEventListener('click', inspectChart);
document.querySelector('[data-action="lamp"]').addEventListener('click', inspectLamp);
document.querySelector('[data-action="cabinet"]').addEventListener('click', inspectCabinet);
document.querySelector('[data-action="door"]').addEventListener('click', inspectDoor);
document.querySelector('[data-action="rug"]').addEventListener('click', inspectRug);
modalClose.addEventListener('click', closeModal);
backdrop.addEventListener('click', closeModal);
document.querySelector('#dismissVictory').addEventListener('click', (event) => {
  const ribbon = document.querySelector('#victoryRibbon');
  ribbon.classList.remove('visible');
  ribbon.setAttribute('aria-hidden', 'true');
  event.currentTarget.blur();
});

document.addEventListener('keydown', (event) => {
  updateClock();
  if (state.timedOut) {
    if ((event.key === 'Enter' || event.key === ' ') &&
      document.activeElement.matches('[data-action="restart"]')) return;
    if (event.key !== 'Tab') event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && modal.classList.contains('open')) {
    event.preventDefault();
    closeModal();
    return;
  }
  if (!modal.classList.contains('open') || !modalContent.querySelector('#codeDisplay')) return;
  if (/^[0-9]$/.test(event.key)) {
    event.preventDefault();
    enterDigit(event.key);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (state.codeSolved) modalContent.querySelector('#turnKey')?.click();
    else submitCipher();
  } else if (event.key === 'Backspace') {
    event.preventDefault();
    updateClock();
    if (isTerminal()) return;
    state.keypad = state.keypad.slice(0, -1);
    updateCodeDisplay();
  }
});

renderInventory();
updateHintAvailability();
