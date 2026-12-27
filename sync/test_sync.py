import unittest
from unittest import mock

import sync

AUTO, MANUAL, HUB = "Fichier /auto", "Fichier /manual", "Secret GitHub Actions X (R)"
INVENTORY = {AUTO: {"sync": "auto"}, MANUAL: {"sync": "manual"}, HUB: {"sync": "auto"}}


class Plan(unittest.TestCase):
    def plan(self, *keys, state=None):
        state = state or {"salt": "s", "applied": {}}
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
        self.assertEqual((todo, len(problems)), ([], 1))

    def test_a_secret_starts_from_the_first_value_seen(self):
        state = {"salt": "s", "applied": {}}
        self.assertEqual(self.plan(("A", [HUB], "one"), state=state), ([], []))
        self.assertEqual(self.plan(("A", [HUB], "two"), state=state), ([("A", "two", [HUB])], []))


if __name__ == "__main__":
    unittest.main()
