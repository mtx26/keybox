import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import sync

AUTO, MANUAL, HUB = "Fichier /auto", "Fichier /manual", "Secret GitHub Actions X (R)"
INVENTORY = {AUTO: {"sync": "auto"}, MANUAL: {"sync": "manual"}, HUB: {"sync": "auto"},
             "Secret GitHub Actions * (me/*)": {"sync": "new"}, "Fichier /new/*": {"sync": "new"}}
NEW = "Secret GitHub Actions N (me/R)"


class Plan(unittest.TestCase):
    def plan(self, *keys, state=None):
        state = state or {"salt": "s", "applied": {}, "created": []}
        with mock.patch.object(sync.Path, "read_text", return_value="old\n"):
            return sync.plan([{"name": n, "places": p, "value": v} for n, p, v in keys], INVENTORY, state)

    def test_only_a_changed_auto_place_is_applied(self):
        self.assertEqual(self.plan(("A", [AUTO], "old")), ([], []))
        self.assertEqual(self.plan(("A", [AUTO], "new")), ([("A", "new", [AUTO])], []))

    def test_a_manual_place_holds_the_whole_key(self):
        todo, problems = self.plan(("A", [AUTO, MANUAL], "new"))
        self.assertEqual((todo, len(problems)), ([], 1))

    def test_the_vault_cannot_name_a_place_nor_share_one(self):
        todo, problems = self.plan(("A", ["Fichier /etc/passwd"], "new"))
        self.assertEqual((todo, len(problems)), ([], 1))
        todo, problems = self.plan(("A", [AUTO], "old"), ("B", [AUTO], "new"))
        self.assertEqual((todo, len(problems)), ([], 2))

        todo, problems = self.plan(("B", [AUTO], "new"), ("A", [AUTO], "old"))
        self.assertEqual((todo, len(problems)), ([], 2))

    def test_an_unreadable_place_holds_the_whole_key(self):
        state = {"salt": "s", "applied": {HUB: "other"}, "created": []}
        for place in (AUTO, MANUAL):
            with mock.patch.object(sync.Path, "read_text", side_effect=OSError):
                todo, problems = sync.plan([{"name": "A", "places": [HUB, place], "value": "new"}], INVENTORY, state)
            self.assertEqual((todo, len(problems)), ([], 1))

    def test_a_change_of_an_unreadable_manual_file_is_told(self):
        state = {"salt": "s", "applied": {}, "created": []}
        with mock.patch.object(sync.Path, "read_text", side_effect=OSError):
            plans = [sync.plan([{"name": "A", "places": [MANUAL], "value": v}], INVENTORY, state) for v in ("one", "one", "two")]
        self.assertEqual([(todo, len(problems)) for todo, problems in plans], [([], 0), ([], 0), ([], 1)])

    def test_a_place_chosen_in_the_vault_is_only_created(self):
        with mock.patch.object(sync, "exists", return_value=False):
            self.assertEqual(self.plan(("A", [NEW], "v")), ([("A", "v", [NEW])], []))
            self.assertEqual(self.plan(("A", [AUTO, NEW], "new")), ([("A", "new", [AUTO, NEW])], []))
            for held in ("Secret GitHub Actions N (other/R)", "Secret Docker n", "Fichier /new/../etc/passwd", "Fichier /etc/passwd",
                         "Fichier /new/*", "Secret GitHub Actions --body=x (me/R)", "Secret GitHub Actions * (me/*)"):
                todo, problems = self.plan(("A", [held], "v"))
                self.assertEqual((todo, len(problems)), ([], 1), held)
            self.assertEqual(self.plan(("A", [MANUAL, NEW], "new"))[0], [])
        with mock.patch.object(sync, "exists", return_value=True):
            todo, problems = self.plan(("A", [NEW], "v"))
        self.assertEqual((todo, len(problems)), ([], 1))

    def test_a_place_in_words_is_changed_by_hand(self):
        state = {"salt": "s", "applied": {}, "created": []}
        plans = [self.plan(("A", ["The shop's website"], v), state=state) for v in ("one", "two")]
        self.assertEqual([(todo, len(problems)) for todo, problems in plans], [([], 0), ([], 1)])

    def test_a_created_place_follows_the_vault(self):
        state = {"salt": "s", "applied": {}, "created": [NEW]}
        state["applied"][NEW] = sync.mark_of(state, "one")
        self.assertEqual(self.plan(("A", [NEW], "one"), state=state), ([], []))
        self.assertEqual(self.plan(("A", [NEW], "two"), state=state), ([("A", "two", [NEW])], []))

    def test_a_created_place_loses_its_right_with_its_pattern(self):
        state = {"salt": "s", "applied": {}, "created": ["Fichier /old/f"]}
        todo, problems = self.plan(("A", ["Fichier /old/f"], "new"), state=state)
        self.assertEqual((todo, len(problems)), ([], 1))

    def test_a_new_file_never_replaces_another(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "f"
            sync.set_file(str(target), "one", True)
            self.assertEqual((target.read_text(), target.stat().st_mode & 0o777), ("one", 0o600))
            with self.assertRaises(FileExistsError):
                sync.set_file(str(target), "two", True)
            self.assertEqual((target.read_text(), len(list(Path(folder).iterdir()))), ("one", 1))
            sync.set_file(str(target), "two", False)
            self.assertEqual(target.read_text(), "two")

    def test_a_secret_starts_from_the_first_value_seen(self):
        state = {"salt": "s", "applied": {}, "created": []}
        self.assertEqual(self.plan(("A", [HUB], "one"), state=state), ([], []))
        self.assertEqual(self.plan(("A", [HUB], "two"), state=state), ([("A", "two", [HUB])], []))


class Outage(unittest.TestCase):
    """Passes one after the other, at the given minute, with what the reader answers."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.target = Path(folder.name) / "key"
        self.target.write_text("old")
        inventory = Path(folder.name) / "inventory.json"
        inventory.write_text(json.dumps([{"places": f"Fichier {self.target}", "sync": "auto"}]))
        self.told, self.log, self.lost = [], [], None
        for name, value in {"INVENTORY": inventory, "STATE": Path(folder.name) / "state.json", "HOST": "", "APPLY": True,
                            "ALERT_AFTER": 900, "login": lambda: "", "notify": self.told.append}.items():
            self.patch(mock.patch.object(sync, name, value))
        self.patch(mock.patch("builtins.print", lambda *lines, **_: self.log.extend(lines)))

    def patch(self, patcher):
        patcher.start()
        self.addCleanup(patcher.stop)

    def at(self, minute, code=0, said="", value="old", place=None):
        """Returns in how many seconds the next pass comes."""
        keys = {"keys": [{"name": "A", "places": [place or f"Fichier {self.target}"], "value": value}]}
        answer = subprocess.CompletedProcess([], code, json.dumps(keys), said)
        with mock.patch.object(sync.subprocess, "run", side_effect=[answer if code is not None else subprocess.TimeoutExpired("node", 120)]), \
                mock.patch.object(sync.time, "monotonic", return_value=minute * 60.0):
            due, self.lost = sync.safely(self.lost)
        return due - minute * 60

    def test_one_failure_is_logged_and_tried_again_soon(self):
        self.assertEqual(self.at(0, 75, "Pas de réponse (HTTP 503)\n"), sync.RETRY)
        self.assertEqual(self.at(1), sync.INTERVAL)
        self.assertEqual(self.told, [])
        self.assertIn("HTTP 503", self.log[0])

    def test_an_outage_is_told_once_and_another_one_again(self):
        for start in (0, 100):
            for minute, code in ((0, 75), (14, None), (15, 75), (16, -9), (60, None)):
                self.at(start + minute, code, "x")
                self.assertEqual(len(self.told), (start > 0) + (minute >= 15), minute)
            self.at(start + 61)

    def test_an_answer_ends_the_count(self):
        for minute, code in ((0, 75), (10, 0), (11, 75), (25, 75)):
            self.at(minute, code)
        self.assertEqual(self.told, [])

    def test_a_refusal_is_told_at_once(self):
        self.assertEqual(self.at(0, 1, "Adresse ou mot de passe refusé."), sync.INTERVAL)
        self.assertEqual(self.told, ["coffre illisible : Adresse ou mot de passe refusé."])

    def test_a_key_changed_during_the_outage_is_applied_after_it(self):
        self.at(0, 75)
        self.at(20, 75)
        self.at(21, value="new")
        self.assertEqual(self.target.read_text(), "new")
        self.assertEqual(self.told[1:], ["A : changée"])

    def test_an_outage_does_not_repeat_the_other_problems(self):
        for minute, code in ((0, 0), (1, 75), (20, 75), (21, 0)):
            self.at(minute, code, place="Fichier /unknown")
        self.assertEqual(self.told, ["A : emplacement inconnu", sync.UNREACHABLE])

    def test_a_single_pass_tells_at_once(self):
        with mock.patch.object(sync.subprocess, "run", return_value=subprocess.CompletedProcess([], 75, "", "x")):
            sync.once()
        self.assertEqual(self.told, [sync.UNREACHABLE])


if __name__ == "__main__":
    unittest.main()
