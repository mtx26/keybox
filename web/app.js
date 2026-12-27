import * as vault from "./vault.js";
import { native } from "./host.js";
import * as places from "./places.js";

const IDLE = 5 * 60_000;
const $ = (id) => document.getElementById(id);
const DAY = 86_400_000;
let data = { keys: [], missing: [] };
let filter = "all";
let current = null;
let settings = {};
let until = 0;
let masking;
let noticing;
let dirty = false;

function show(name) {
  for (const v of ["open", "list", "key", "edit"]) $(`v-${v}`).hidden = v !== name;
  mask();
  dirty = false;
  if (name !== "edit") $("f-edit").reset();
  scrollTo(0, 0);
}

// Each screen is a history entry, so that the phone's back gesture works. The address never changes.
function view(name, how = "pushState") {
  history[how]({ view: name }, "");
  show(name);
}

const leave = () => !dirty || confirm("Abandonner ce que tu as saisi ?");
addEventListener("popstate", ({ state }) => {
  if (!until) return show("open");
  if (!leave()) return history.pushState({ view: "edit" }, "");
  if (state?.view === "key" && current?.filled) return openKey(current, null);
  if (state?.view !== "list") history.replaceState({ view: "list" }, "");
  show("list");
});

// A confirmation leaves by itself; an error stays until it is read.
function say(message, error = false) {
  clearTimeout(noticing);
  $("status").textContent = error ? "" : message;
  $("alert").textContent = error ? message : "";
  $("dismiss").hidden = !error;
  $("notice").hidden = !message;
  if (message && !error) noticing = setTimeout(say, 5000, "");
}

function mask() {
  clearTimeout(masking);
  $("k-value").textContent = "";
  $("k-value").hidden = true;
  $("k-blade").hidden = false;
  $("show").lastElementChild.textContent = "Afficher";
}

// A key's outline, cut from its name: something to recognise it by. Never from its value.
function blade(svg, name) {
  let h = 2166136261;
  for (const c of name) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  let path = "M42 4a38 38 0 1 0 0 76 38 38 0 0 0 36-26H92";
  let x = 92;
  for (let i = 0; i < 8; i++) {
    h = Math.imul(h ^ (h >>> 13), 1540483477) >>> 0;
    const depth = 56 - ((h >>> 8) % 5) * 4;
    path += `L${x + 7} ${depth}H${x + 18}L${x + 25} 58`;
    x += 25;
  }
  svg.firstElementChild.setAttribute("d", `${path}L316 42 302 30H78A38 38 0 0 0 42 4ZM28 32a10 10 0 1 1 0 20 10 10 0 0 1 0-20Z`);
}

function closed(message = "") {
  vault.close();
  data = { keys: [], missing: [] };
  current = null;
  until = 0;
  for (const id of ["keys", "k-details", "k-todo"]) $(id).replaceChildren();
  view("open", "replaceState");
  welcome();
  say(message);
}

// Every action keeps the vault open for five more minutes.
async function call(action, ...args) {
  if (action !== "open" && !until) throw new Error("Le coffre s'est refermé. Ouvre-le à nouveau.");
  const answer = await vault[action](...args);
  if (action !== "open" && !until) throw new Error("Le coffre s'est refermé. Ouvre-le à nouveau.");
  until = Date.now() + IDLE;
  return answer;
}

// One action at a time, its button disabled, its error shown.
const act = (button, work) => async (event) => {
  event?.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  say("");
  try {
    await work(event);
  } catch (e) {
    say(e.message, true);
  } finally {
    button.disabled = false;
  }
};

const days = (date) => Math.round((Date.parse(date) - Date.parse(new Date().toLocaleDateString("sv-SE"))) / DAY);
const long = (date) => new Date(`${date}T12:00`).toLocaleDateString("fr-BE", { day: "numeric", month: "long", year: "numeric" });
function age(date) {
  const n = -days(date);
  return n < 1 ? "aujourd'hui" : n < 60 ? `${n} jour${n > 1 ? "s" : ""}` : `${Math.floor(n / 30.4)} mois`;
}
function late(key) {
  if (key.expires) {
    const n = days(key.expires);
    if (n < 0) return "Expirée";
    if (n <= 30) return n ? `Expire dans ${n} jour${n > 1 ? "s" : ""}` : "Expire aujourd'hui";
  }
  return key.created && days(key.created) < -365 ? "Plus d'un an" : "";
}

const el = (tag, text, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.append(document.createElementNS("http://www.w3.org/2000/svg", "use"));
  svg.firstChild.setAttribute("href", `#i-${name}`);
  return svg;
}

function row(key) {
  const li = el("li", "");
  const open = el("button", "", "row");
  const line = el("span", "");
  const state = late(key) || (key.created ? age(key.created) : "");
  line.append(key.service || key.name, el("small", key.filled ? state : "à remplir", late(key) ? "late" : ""));
  open.append(line);
  if (key.service) open.append(el("small", key.name, "code"));
  if (key.places) {
    const goes = el("small", "", "type");
    for (const { kind, title } of links(key)) {
      const one = el("span", "");
      one.append(icon(kind), title);
      goes.append(one);
    }
    open.append(goes);
  }
  if (key.sync) open.append(el("small", key.pair ? `${key.sync}, avec ${key.pair.replaceAll("\n", ", ")}` : key.sync, "type"));
  open.onclick = () => (key.filled ? openKey(key) : edit(key));
  li.append(open);
  if (key.filled) {
    const take = el("button", "", "take");
    take.setAttribute("aria-label", `Copier ${key.name}`);
    take.append(icon("copy"));
    take.onclick = act(take, () => copy(key));
    li.append(take);
  }
  return li;
}

const EMPTY = {
  all: "Le coffre est vide. Ajoute une clé, ou commence par la liste « À remplir ».",
  late: "Rien à surveiller : aucune clé n'expire dans les 30 jours ni n'a plus d'un an.",
  missing: "Toutes les clés connues sont dans le coffre.",
};

function draw() {
  const choices = { all: ["Toutes", data.keys], late: ["À surveiller", data.keys.filter(late)], missing: ["À remplir", data.missing] };
  $("filters").replaceChildren(
    ...Object.entries(choices).map(([name, [label, keys]]) => {
      const b = el("button", label);
      b.append(el("span", keys.length));
      b.setAttribute("aria-pressed", name === filter);
      b.onclick = () => {
        filter = name;
        scrollTo(0, 0);
        draw();
        $("filters").querySelector("[aria-pressed=true]").focus();
      };
      return b;
    }),
  );
  const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const words = plain($("search").value).split(/\s+/).filter(Boolean);
  const shown = choices[filter][1].filter((k) => words.every((w) => plain([k.name, k.service, k.project, k.use, k.places, k.sync].join(" ")).includes(w)));
  const groups = Object.groupBy(shown, (k) => k.project || "Sans projet");
  const order = (a, b) => a.localeCompare(b, "fr", { sensitivity: "base" });
  $("keys").replaceChildren(
    ...Object.keys(groups).sort(order).flatMap((project) => {
      const ul = el("ul", "");
      ul.append(...groups[project].sort((a, b) => order(a.service || a.name, b.service || b.name) || order(a.name, b.name)).map(row));
      return [el("h2", project), ul];
    }),
  );
  if (!shown.length) $("keys").append(el("p", words.length ? "Aucune clé ne correspond. Essaie un autre mot ou une autre liste." : EMPTY[filter], "empty"));
}

async function refresh(fresh) {
  data = await call("list", fresh);
  if (data.unreadable) say(`${data.unreadable} élément(s) du coffre sont illisibles.`, true);
  draw();
  $("repositories").replaceChildren(...[...new Set(everywhere().map(repositoryOf).filter(Boolean))].map((v) => Object.assign(document.createElement("option"), { value: v })));
  for (const [id, field] of [["services", "service"], ["projects", "project"]])
    $(id).replaceChildren(...[...new Set([...data.keys, ...data.missing].map((k) => k[field]).filter(Boolean))].map((v) => Object.assign(document.createElement("option"), { value: v })));
}

// The type of a key, given by whoever fills the vault (tools/fill.sh): what happens to its services.
const TYPES = {
  "Automatique": "Le serveur met la nouvelle clé en place tout seul, en quelques minutes.",
  "À la main": "Seul le coffre change. Remplace aussi la clé là où les services la lisent.",
  [vault.LOCKED]: "Cette clé ne doit pas changer : ce qu'elle protège deviendrait illisible.",
};
const WHERE = { "Automatique": "Le serveur la met ici", "À la main": "À remplacer toi-même ici" };
// Each place of a key; its title is in words when they are known.
function links(key) {
  const words = (key.targets ?? "").split("\n");
  return (key.places ?? "").split("\n").map((place, i) => ({ place, words: words[i] ?? "" })).filter(({ place }) => place).map(({ place, words }) => {
    const link = places.read(place);
    return { ...link, place, words, title: words || link.title };
  });
}
const everywhere = () => [...data.keys, ...data.missing].flatMap(links);
// The account of a repository written without one, if the vault knows only one account.
function repositoryOf({ repository = "" }) {
  if (!repository || repository.includes("/")) return repository;
  const accounts = new Set(everywhere().flatMap((l) => (l.repository?.includes("/") ? [l.repository.split("/")[0]] : [])));
  return accounts.size === 1 ? `${[...accounts][0]}/${repository}` : "";
}
function place(link, ...more) {
  const li = el("li", "");
  const text = el("span", link.title);
  if (link.code) text.append(el("small", link.code, "code"));
  li.append(icon(link.kind), text, ...more);
  return li;
}
function destinations(key) {
  const ul = el("ul", "", "where");
  for (const link of links(key)) {
    const repository = repositoryOf(link);
    if (!repository) {
      ul.append(place(link));
      continue;
    }
    const open = el("button", "", "take");
    open.setAttribute("aria-label", `Ouvrir les secrets de ${repository} sur GitHub`);
    open.append(icon("open"));
    open.onclick = () => native("browse", { url: `https://github.com/${repository}/settings/secrets/actions` });
    ul.append(place(link, open));
  }
  return ul;
}
// The other keys to change at the same time, as buttons that open them.
function partners(key) {
  const ul = el("ul", "", "partners");
  for (const name of key.pair.split("\n").filter(Boolean)) {
    const li = el("li", "");
    const other = [...data.keys, ...data.missing].find((k) => k.name === name);
    const open = el(other ? "button" : "span", name, "code");
    if (other) open.onclick = () => (other.filled ? openKey(other) : edit(other));
    li.append(open);
    ul.append(li);
  }
  return ul;
}

function openKey(key, how = "pushState") {
  current = key;
  $("k-title").textContent = key.service || key.name;
  $("k-name").textContent = key.service ? key.name : "";
  blade($("k-blade"), key.name);
  $("k-todo").hidden = true;
  const rows = [["Projet", key.project], ["Type", key.sync], ["Sert à", key.use], ["Créée le", key.created && long(key.created)], ["Expire le", key.expires && `${long(key.expires)}${late(key) ? ` (${late(key).toLowerCase()})` : ""}`]];
  const link = key.revoke.startsWith("https://");
  if (!link) rows.push(["Où la révoquer", key.revoke]);
  $("k-details").replaceChildren(...rows.filter(([, v]) => v).flatMap(([t, v]) => [el("dt", t), el("dd", v)]));
  $("k-type").replaceChildren(...(key.places ? [el("h2", WHERE[key.sync] ?? "Utilisée dans"), destinations(key)] : []), el("p", TYPES[key.sync] ?? "", "soft"));
  $("k-type").hidden = !key.places && !TYPES[key.sync];
  $("k-pair").hidden = !key.pair;
  $("k-pair").replaceChildren(el("h2", "À changer en même temps"), partners(key));
  $("k-revoke").hidden = !link;
  if (link) {
    $("k-revoke").href = key.revoke;
    $("k-revoke").textContent = `Révoquer sur ${new URL(key.revoke).host}`;
  }
  how ? view("key", how) : show("key");
}

// The destinations of the key being edited.
let linked = [];
const HINTS = {
  github: ["Nom du secret", "Le serveur le crée dans ce dépôt. S'il existe déjà, rien n'est écrasé."],
  docker: ["Nom du secret", "Le serveur le crée. Un service ne le lit que si sa stack le déclare."],
  file: ["Chemin du fichier", "Le serveur le crée, dans les dossiers que tu lui as permis."],
  other: ["Où", "À remplacer toi-même : le serveur ne connaît pas cet endroit."],
};
const linkField = (id) => $(id).querySelector("input");
function drawLinks() {
  $("e-where").replaceChildren(
    ...linked.map((link) => {
      const drop = el("button", "", "take");
      drop.type = "button";
      drop.setAttribute("aria-label", `Ne plus relier à ${link.title} ${link.code}`);
      drop.append(icon("remove"));
      drop.onclick = () => {
        linked = linked.filter((l) => l !== link);
        dirty = true;
        drawLinks();
        $("e-kind").focus();
      };
      return place(link, drop);
    }),
  );
}
function chooseKind() {
  const kind = $("e-kind").value;
  $("e-link").hidden = !kind;
  if (!kind) return;
  const name = $("f-edit").elements.name.value.trim();
  $("e-repository").hidden = kind !== "github";
  $("e-place").firstElementChild.textContent = HINTS[kind][0];
  $("e-hint").textContent = HINTS[kind][1];
  linkField("e-place").value = kind === "github" ? name.toUpperCase().replace(/[^A-Z0-9]+/g, "_") : kind === "docker" ? name.replace(/[^\w.-]+/g, "_") : "";
}
function join() {
  const kind = $("e-kind").value;
  if (!kind) return;
  const line = places.write[kind](linkField("e-place").value.trim(), linkField("e-repository").value.trim());
  const taken = [...data.keys, ...data.missing].find((k) => k.id !== current.id && links(k).some((l) => l.place === line));
  if (taken) throw new Error(`Cet endroit reçoit déjà la clé ${taken.name}.`);
  if (!linked.some((l) => l.place === line)) linked.push(...links({ places: line }));
  $("e-kind").value = "";
  chooseKind();
  drawLinks();
}

function edit(key) {
  current = key;
  linked = links(key);
  const form = $("f-edit");
  view("edit");
  form.reset();
  for (const name of ["name", "service", "project", "use", "created", "expires", "revoke"]) form.elements[name].value = key[name] ?? "";
  drawLinks();
  chooseKind();
  $("e-title").textContent = key.filled ? "Modifier la clé" : key.id ? "Remplir la clé" : "Ajouter une clé";
  $("e-value").textContent = key.filled ? "Nouvelle valeur, vide pour garder l'actuelle" : "Valeur";
  $("e-warning").textContent = TYPES[key.sync] ?? (key.filled ? TYPES["À la main"] : "");
  $("e-warning").hidden = !$("e-warning").textContent;
  const locked = key.filled && key.sync === vault.LOCKED;
  form.elements.value.required = !key.filled;
  form.elements.value.disabled = locked;
  form.elements.value.parentElement.hidden = locked;
  if (key.targets && !locked) $("e-warning").append(` Elle va dans : ${key.targets.replaceAll("\n", " ; ")}.`);
  if (key.pair) $("e-warning").append(` À changer en même temps : ${key.pair.replaceAll("\n", ", ")}.`);
}

async function enter(button, form) {
  const label = button.textContent;
  button.textContent = "Ouverture…";
  try {
    await call("open", { ...form, device: settings.device, collection: settings.collection });
    await refresh(false);
  } finally {
    button.textContent = label;
  }
  view("list", "replaceState");
}

// Face ID first when the phone remembers the password.
function welcome(typed = false) {
  const face = settings.remembered && !typed;
  $("f-open").hidden = face;
  $("face").hidden = $("other").hidden = !face;
  $("o-help").hidden = face;
  for (const name of ["server", "email"]) $("f-open").elements[name].value = settings[name] ?? "";
}

$("f-open").onsubmit = act($("f-open").querySelector("button"), async () => {
  const { elements } = $("f-open");
  let server;
  try {
    server = new URL(elements.server.value.trim());
  } catch {}
  if (server?.protocol !== "https:") throw new Error("L'adresse de Vaultwarden doit commencer par https://.");
  const form = { server: server.href.replace(/\/+$/, ""), email: elements.email.value.trim().toLowerCase(), password: elements.password.value };
  await native("server", { server: form.server });
  try {
    await enter($("f-open").querySelector("button"), form);
  } finally {
    elements.password.value = "";
  }
  // The vault is open: a refused Face ID must not close it.
  settings = await native("remember", { ...form, password: elements.remember.checked ? form.password : null }).catch((e) => (say(e.message, true), settings));
});
$("face").onclick = act($("face"), async () => {
  const password = await native("password");
  await native("server", { server: settings.server });
  await enter($("face"), { server: settings.server, email: settings.email, password });
});
$("other").onclick = () => welcome(true);
$("close").onclick = () => closed();
$("add").onclick = () => edit({});
$("search").oninput = draw;
$("edit").onclick = () => edit(current);
$("e-kind").onchange = chooseKind;
$("e-join").onclick = act($("e-join"), join);
$("dismiss").onclick = () => say("");
for (const b of document.querySelectorAll(".back")) b.onclick = () => history.back();

$("show").onclick = act($("show"), async () => {
  if (!$("k-value").hidden) return mask();
  const key = current;
  const value = await call("value", key.id);
  if (current !== key || $("v-key").hidden) return;
  $("k-value").textContent = value;
  $("k-value").hidden = false;
  $("k-blade").hidden = true;
  $("show").lastElementChild.textContent = "Masquer";
  masking = setTimeout(mask, 30_000);
});
async function copy(key) {
  await native("copy", { text: await call("value", key.id) });
  say(`${key.service || key.name} : clé copiée. Elle reste dans le presse-papiers jusqu'à la prochaine copie.`);
}
$("copy").onclick = act($("copy"), () => copy(current));
$("f-edit").onsubmit = act($("f-edit").querySelector(".main"), async () => {
  join(); // a destination typed but not yet added
  const sent = Object.fromEntries(new FormData($("f-edit")));
  const old = current;
  sent.places = linked.map((l) => l.place).join("\n");
  sent.targets = linked.map((l) => l.words).join("\n").trimEnd();
  if (!old.sync && linked.length) sent.sync = linked.some((l) => l.kind === "other") ? "À la main" : "Automatique";
  const known = links(old).map((l) => l.place);
  const added = linked.filter((l) => l.kind !== "other" && !known.includes(l.place));
  const key = await call("save", { ...sent, id: old.id });
  await refresh(false);
  dirty = false;
  // An edit came from the key's screen: go back to it instead of stacking a second one.
  if (old.filled) {
    current = key;
    await new Promise((done) => (addEventListener("popstate", done, { once: true }), history.back()));
  } else openKey(key, "replaceState");
  const changed = old.filled && sent.value?.trim();
  if (changed && key.pair) {
    $("k-todo").replaceChildren("Change aussi maintenant, sinon le service s'arrêtera :", partners(key));
    $("k-todo").hidden = false;
  } else if (changed && key.sync !== "Automatique") {
    const places = destinations(key);
    $("k-todo").replaceChildren(places.childElementCount ? "Le coffre a la nouvelle clé, pas les services. Remplace-la aussi ici :" : "Le coffre a la nouvelle clé, pas les services qui l'utilisent.", places);
    $("k-todo").hidden = false;
  }
  const going = key.sync === "Automatique" && sent.value?.trim() ? links(key) : added;
  say(going.length ? `Enregistrée. Le serveur la met dans quelques minutes ici : ${going.map((l) => l.title).join(" ; ")}.` : "Enregistrée dans le coffre.");
});

// Typing a long form counts as activity.
$("f-edit").oninput = () => {
  dirty = true;
  if (until) until = Date.now() + IDLE;
};
setInterval(() => {
  if (!until) return;
  const left = until - Date.now();
  if (left <= 0) return closed("Coffre refermé après un moment sans action.");
  $("left").textContent = `dans ${Math.ceil(left / 60_000)}\u00a0min`;
}, 1000);
$("k-revoke").onclick = (event) => {
  event.preventDefault();
  native("browse", { url: current.revoke });
};

// The clock stops while the phone sleeps: check as soon as the page is seen again.
document.addEventListener("visibilitychange", () => until && Date.now() > until && closed("Coffre refermé après un moment sans action."));

blade(document.querySelector("#v-open .blade"), "Mes clés");
view("open", "replaceState");
native("settings").then((known) => {
  settings = known;
  welcome();
});
