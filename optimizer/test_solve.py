import unittest
import itertools
import random
from solve import solve


class OptimizerTests(unittest.TestCase):
    def test_selects_combined_feasible_plan(self):
        # Fixed balances include rent, insurance, and payroll; choices add the
        # supplier and settlement flows to those checkpoints. Friday is listed
        # first as the explicit tie-break preference among equal-cost plans.
        problem = {'baseBalancesCents': [840000, 840000, 551200, 151200, 151200], 'reserveCents': 200000,
                   'obligations': [
                       {'id': 'supplier', 'choices': [
                           {'id': 'supplier-friday', 'eligible': True, 'costCents': 0, 'deltasCents': [0, 0, 0, 0, -180000]},
                           {'id': 'supplier-tuesday', 'eligible': True, 'costCents': 0, 'deltasCents': [0, -180000, 0, 0, 0]}]},
                       {'id': 'settlement', 'choices': [
                           {'id': 'standard', 'eligible': True, 'costCents': 0, 'deltasCents': [0, 0, 0, 0, 314000]},
                           {'id': 'accelerated', 'eligible': True, 'costCents': 1884, 'deltasCents': [0, 0, 0, 312116, 0]}]}]}
        result = solve(problem)
        self.assertEqual(result['status'], 'OPTIMAL')
        self.assertEqual({x['choiceId'] for x in result['choices']}, {'supplier-friday', 'accelerated'})
        self.assertEqual(result['balancesCents'][-1], 283316)
        self.assertEqual(result['costCents'], 1884)
        self.assertFalse(result['approvalReady'])

    def test_tied_cost_uses_declared_choice_order(self):
        problem = {'baseBalancesCents': [1000], 'reserveCents': 0, 'obligations': [
            {'id': 'x', 'choices': [
                {'id': 'first', 'eligible': True, 'costCents': 0, 'deltasCents': [-100]},
                {'id': 'second', 'eligible': True, 'costCents': 0, 'deltasCents': [-100]}]}]}
        result = solve(problem)
        self.assertEqual(result['choices'][0]['choiceId'], 'first')
        self.assertTrue(result['tieBreakComplete'])

    def test_ineligible_and_infeasible_never_get_plan(self):
        problem = {'baseBalancesCents': [1000], 'reserveCents': 1000, 'obligations': [
            {'id': 'x', 'choices': [{'id': 'x1', 'eligible': False, 'costCents': 0, 'deltasCents': [0]}]}]}
        result = solve(problem)
        self.assertEqual(result['status'], 'INFEASIBLE')
        self.assertEqual(result['choices'], [])

    def test_matches_exhaustive_minimum_for_tiny_instances(self):
        rng = random.Random(27)
        for case in range(12):
            base = [rng.randint(400, 1200) for _ in range(3)]
            groups = []
            for group in range(3):
                choices = []
                for choice in range(2):
                    choices.append({'id': f'{group}-{choice}', 'eligible': True, 'costCents': rng.randint(0, 20), 'deltasCents': [rng.randint(-300, 100) for _ in base]})
                groups.append({'id': str(group), 'choices': choices})
            problem = {'baseBalancesCents': base, 'reserveCents': 100, 'obligations': groups}
            feasible = []
            for combination in itertools.product(*(group['choices'] for group in groups)):
                balances = [base[i] + sum(sum(choice['deltasCents'][:i + 1]) for choice in combination) for i in range(len(base))]
                if min(balances) >= 100:
                    feasible.append(sum(choice['costCents'] for choice in combination))
            result = solve(problem)
            if not feasible:
                self.assertEqual(result['status'], 'INFEASIBLE', case)
            else:
                self.assertEqual(result['status'], 'OPTIMAL', case)
                self.assertEqual(result['costCents'], min(feasible), case)
                self.assertGreaterEqual(min(result['balancesCents']), 100)

    def test_dependencies_must_be_known(self):
        problem = {'baseBalancesCents': [1000], 'reserveCents': 0, 'obligations': [
            {'id': 'x', 'choices': [{'id': 'x1', 'eligible': True, 'costCents': 0, 'deltasCents': [0], 'requires': ['missing']}]}]}
        with self.assertRaises(ValueError):
            solve(problem)


if __name__ == '__main__':
    unittest.main()
