// Where a key goes: one line of text per place, shared with keybox-sync (docs/sync.md).
const KINDS = [
  ["github", /^Secret GitHub Actions (\S+) \((\S+)\)$/, (m) => ({ code: m[1], repository: m[2], title: `GitHub, dépôt ${m[2].split("/").pop()}` })],
  ["docker", /^Secret Docker (\S+)$/, (m) => ({ code: m[1], title: "Service du serveur" })],
  ["file", /^Fichier (.+)$/, (m) => ({ code: m[1], title: "Fichier du serveur" })],
];

export function read(place) {
  for (const [kind, pattern, details] of KINDS) {
    const found = place.match(pattern);
    if (found) return { kind, ...details(found) };
  }
  return { kind: "other", code: "", title: place };
}

const need = (ok, message) => {
  if (!ok) throw new Error(message);
};

// The line for a new place, or why it cannot be one.
export const write = {
  github(name, repository) {
    need(/^[\w.-]+\/[\w.-]+$/.test(repository), "Écris le dépôt avec son compte, comme compte/depot.");
    need(/^(?!GITHUB_)[A-Z_][A-Z0-9_]*$/.test(name), "Nom du secret GitHub : majuscules, chiffres et _, sans commencer par GITHUB_ ni par un chiffre.");
    return `Secret GitHub Actions ${name} (${repository})`;
  },
  docker(name) {
    need(/^[a-zA-Z0-9]([\w.-]{0,56}[a-zA-Z0-9])?$/.test(name), "Nom du secret : lettres, chiffres, - _ et point.");
    return `Secret Docker ${name}`;
  },
  file(path) {
    need(/^(~|)\/\S+$/.test(path) && !path.split("/").includes("..") && !path.endsWith("/"), "Écris le chemin complet du fichier, comme ~/.config/outil/cle.");
    return `Fichier ${path}`;
  },
  other(text) {
    need(text, "Écris où va la clé.");
    return text;
  },
};
