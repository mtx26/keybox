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


if __name__ == "__main__":
    unittest.main()
