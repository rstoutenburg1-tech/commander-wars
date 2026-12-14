// Static preview. All choices live only for this page visit.
const $ = selector => document.querySelector(selector);
const game = $('#game');
const teams = ['Azure', 'Crimson', 'Amber', 'Violet'];
const beasts = ['hawk', 'wolf', 'lion', 'stag'];
const maps = [
  { name: 'Kingsford', size: 250, biome: 'Grassland', time: 'Afternoon', weather: 'Clear' },
  { name: 'Frostfall Pass', size: 400, biome: 'Highlands', time: 'Dawn', weather: 'Snow' },
  { name: 'Thornwood', size: 320, biome: 'Forest', time: 'Dusk', weather: 'Mist' },
];
const mapButtons = maps.map((map, index) => {
  const button = document.createElement('button');
  button.innerHTML = `<img alt="" src="img/maps.svg#map${index}">${map.name}`;
  button.onclick = () => chooseMap(index);
  $('#map-list').append(button);
  return button;
});

function chooseMap(index) {
  const { name, size, biome, time, weather } = maps[index];
  mapButtons.forEach((button, i) => button.setAttribute('aria-pressed', i === index));
  $('#map-name').textContent = name;
  $('#terrain').src = mapButtons[index].firstChild.src;
  $('#terrain').alt = ['Four roads meet at a river crossing', 'A valley between two ridges', 'Woodland paths around a lake'][index];
  $('#size').textContent = `${size} × ${size} m`;
  $('#atmosphere').innerHTML = `<strong>Atmosphere</strong> ${biome} · ${time} · ${weather}`;
}

let online, ready, seats;
function setup(lobby) {
  online = lobby;
  ready = !lobby;
  $('#mode').textContent = online ? 'Online lobby' : 'Solo setup';
  $('#room').hidden = $('#ready').hidden = !online;
  chooseMap(0);
  $('#cards').replaceChildren();
  seats = teams.map((team, index) => {
    const card = $('#card').content.firstElementChild.cloneNode(true);
    card.style.setProperty('--cloth', `var(--team-${team.toLowerCase()})`);
    card.setAttribute('aria-label', team);
    card.querySelector('h3').textContent = team;
    card.querySelector('img').src = `img/${beasts[index]}.svg`;
    const [controller, difficulty, alliance] = card.querySelectorAll('select');
    controller.setAttribute('aria-label', team + ' controller');
    difficulty.setAttribute('aria-label', team + ' AI difficulty');
    alliance.setAttribute('aria-label', team + ' alliance');
    const occupied = index === 0 || (online && index === 1);
    controller.value = occupied ? 'Player' : 'AI';
    controller.disabled = occupied;
    controller.options[0].disabled = !online && !occupied;
    const seat = { card, controller, difficulty, alliance, level: 'Normal', group: index, occupied };
    controller.onchange = refresh;
    difficulty.onchange = () => { seat.level = difficulty.value; };
    alliance.onchange = () => { seat.group = alliance.selectedIndex; refresh(); };
    $('#cards').append(card);
    return seat;
  });
  refresh();
}

function refresh() {
  const groups = new Set();
  let waiting;
  seats.forEach(({ card, controller, difficulty, alliance, level, group, occupied }, i) => {
    const closed = controller.value === 'Closed';
    const ai = controller.value === 'AI';
    card.classList.toggle('closed', closed);
    difficulty.disabled = !ai;
    difficulty.value = ai ? level : '—';
    alliance.disabled = closed;
    alliance.selectedIndex = closed ? 4 : group;
    if (!closed) groups.add(group);

    let name = ai ? 'AI commander' : 'Waiting for player';
    let state = '';
    if (closed) name = 'Sitting out';
    else if (occupied) {
      name = i === 0 ? 'Commander (you)' : 'Rowan';
      if (online) state = i === 0 && !ready ? 'Not ready' : '✓ Ready';
    } else if (!ai) waiting = teams[i];
    card.querySelector('.name').textContent = name;
    card.querySelector('.state').textContent = state;
  });

  const preset = (pairs) => seats.every(({ group }, i) => group === (pairs ? Math.floor(i / 2) : i));
  $('#ffa').setAttribute('aria-pressed', preset(false));
  $('#pairs').setAttribute('aria-pressed', preset(true));
  $('#ready').textContent = ready ? 'Unready' : 'Ready';
  const reason = groups.size < 2 ? 'Choose at least two opposing alliances.'
    : waiting ? `Waiting for a player on Team ${waiting}.`
    : !ready ? 'Select Ready to start the match.' : '';
  $('#start').disabled = Boolean(reason);
  $('#status').textContent = reason || (online ? 'All players ready.' : 'Teams in the same alliance fight together.');
}

function setAlliances(pairs) {
  seats.forEach((seat, i) => { seat.group = pairs ? Math.floor(i / 2) : i; });
  refresh();
}
$('#ffa').onclick = () => setAlliances(false);
$('#pairs').onclick = () => setAlliances(true);
$('#ready').onclick = () => { ready = !ready; refresh(); };

// Settings are staged until Apply. Back discards the staged values.
const defaults = { quality: 'Medium', resolution: '1920 × 1080', mode: 'Borderless', volumes: [80, 50, 75, 90] };
let saved = defaults;
const qualities = [...$('#presets').children];
function quality(value) {
  qualities.forEach(button => button.setAttribute('aria-pressed', button.textContent === value));
}
qualities.forEach(button => { button.onclick = () => quality(button.textContent); });
const volumes = ['Master', 'Music', 'Effects', 'Voices'].map(name => {
  const label = document.createElement('label');
  label.htmlFor = name;
  label.innerHTML = `${name}<output for="${name}"></output><input id="${name}" aria-label="${name}" type="range" min="0" max="100">`;
  const input = label.querySelector('input');
  input.oninput = () => {
    label.querySelector('output').value = input.value + '%';
    input.style.setProperty('--level', input.value + '%');
  };
  $('#audio').append(label);
  return input;
});
function displaySettings(values) {
  quality(values.quality);
  $('#resolution').value = values.resolution;
  $('#window-mode').value = values.mode;
  volumes.forEach((input, i) => { input.value = values.volumes[i]; input.oninput(); });
}
$('#defaults').onclick = () => displaySettings(defaults);
$('#apply').onclick = () => {
  saved = {
    quality: $('#presets [aria-pressed="true"]').textContent,
    resolution: $('#resolution').value,
    mode: $('#window-mode').value,
    volumes: volumes.map(input => input.value),
  };
  go('back');
};

// Use index.html?offline to preview the unavailable Online action from disk.
if (new URLSearchParams(location.search).has('offline')) {
  const button = $('[data-go="online"]');
  button.disabled = true;
  button.insertAdjacentHTML('beforeend', '<small>Unavailable offline</small>');
}

let previous;
function go(to) {
  const from = game.dataset.screen;
  let focus;
  if (to === 'settings' || to === 'quit') {
    previous = from;
    if (to === 'settings') displaySettings(saved);
  } else if (to === 'back') {
    to = previous;
    focus = `[data-go="${from}"]`;
  } else if (to === 'solo' || to === 'online') {
    setup(to === 'online');
    focus = to === 'solo' ? '#start' : '#ready';
    to = 'setup';
  } else if (to === 'home' && from === 'setup') {
    focus = online ? '[data-go="online"]' : '[data-go="solo"]';
  }
  $('#' + from).hidden = true;
  const screen = $('#' + to);
  screen.hidden = false;
  game.dataset.screen = to;
  game.classList.toggle('in-match', to === 'match' || to === 'pause' ||
    (previous === 'pause' && ['settings', 'quit'].includes(to)));
  screen.querySelector(focus || 'button').focus();
}
game.addEventListener('click', event => {
  const action = event.target.closest('[data-go]');
  if (action) go(action.dataset.go);
});
document.addEventListener('keydown', event => {
  const screen = game.dataset.screen;
  const vertical = ['home', 'pause', 'quit'].includes(screen);
  if (event.key === 'Tab' || (vertical && ['ArrowUp', 'ArrowDown'].includes(event.key))) {
    const controls = [...$('#' + screen).querySelectorAll('button:enabled, select:enabled, input:enabled')];
    const index = controls.indexOf(document.activeElement);
    const reverse = event.shiftKey || event.key === 'ArrowUp';
    const next = index === -1 ? (reverse ? controls.length - 1 : 0) : index + (reverse ? -1 : 1);
    event.preventDefault();
    controls[(next + controls.length) % controls.length].focus();
  }
  if (event.repeat) return;
  if (event.key === 'F10' && ['match', 'pause'].includes(screen)) {
    event.preventDefault();
    go(screen === 'match' ? 'pause' : 'match');
  }
  if (event.key === 'Escape') {
    const back = { match: 'pause', pause: 'match', quit: 'back', settings: 'back', setup: 'home', end: 'home', home: 'quit' };
    go(back[screen]);
  }
});
