#!/usr/bin/env python3
"""CP-SAT cash timing optimizer. Works only on explicitly supplied candidate choices.

This module does not query financial institutions, establish rail eligibility, or
submit payments. All timestamps/eligibility must be validated by its caller.
"""
import json
import sys
import time
import ortools
from ortools.sat.python import cp_model

MAX_AMOUNT = 10**12


def integer(value, label, minimum=-MAX_AMOUNT, maximum=MAX_AMOUNT):
    if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
        raise ValueError(f"{label} must be an integer in range")
    return value


def solve(problem):
    base = problem.get('baseBalancesCents')
    groups = problem.get('obligations')
    if not isinstance(base, list) or not 1 <= len(base) <= 64:
        raise ValueError('one to 64 checkpoint balances required')
    base = [integer(value, 'balance') for value in base]
    reserve = integer(problem.get('reserveCents'), 'reserve', 0)
    if not isinstance(groups, list) or not 1 <= len(groups) <= 50:
        raise ValueError('one to 50 obligations required')
    model = cp_model.CpModel()
    variables = {}
    indexed = []
    group_variables = []
    group_ids = set()
    choice_ids = set()
    for group in groups:
        gid = group.get('id')
        choices = group.get('choices')
        if not isinstance(gid, str) or not gid or gid in group_ids:
            raise ValueError('obligation IDs must be unique')
        group_ids.add(gid)
        if not isinstance(choices, list) or not 1 <= len(choices) <= 30:
            raise ValueError('each obligation needs one to 30 choices')
        vars_for_group = []
        for choice in choices:
            cid = choice.get('id')
            if not isinstance(cid, str) or not cid or cid in choice_ids:
                raise ValueError('choice IDs must be globally unique')
            choice_ids.add(cid)
            if not isinstance(choice.get('eligible'), bool):
                raise ValueError('choice eligibility must be explicit')
            effects = choice.get('deltasCents')
            if not isinstance(effects, list) or len(effects) != len(base):
                raise ValueError('each choice needs one delta per checkpoint')
            effects = [integer(value, 'delta') for value in effects]
            cost = integer(choice.get('costCents'), 'cost')
            var = model.new_bool_var(f'choice_{len(indexed)}')
            if not choice['eligible']:
                model.add(var == 0)
            variables[cid] = var
            vars_for_group.append(var)
            indexed.append((gid, cid, var, effects, cost, choice))
        model.add_exactly_one(vars_for_group)
        group_variables.append(vars_for_group)
    for _, _, var, _, _, choice in indexed:
        dependencies = choice.get('requires', [])
        if not isinstance(dependencies, list) or any(not isinstance(dep, str) or dep not in variables for dep in dependencies):
            raise ValueError('unknown choice dependency')
        for dep in dependencies:
            model.add_implication(var, variables[dep])
    for checkpoint, balance in enumerate(base):
        # Deltas are changes at each checkpoint, so all earlier deltas carry forward.
        terms = [var * sum(effects[:checkpoint + 1]) for _, _, var, effects, _, _ in indexed]
        model.add(balance + sum(terms) >= max(0, reserve))
    total_cost = sum(var * cost for _, _, var, _, cost, _ in indexed)
    model.minimize(total_cost)
    solver = cp_model.CpSolver()
    deadline = time.monotonic() + 2.0
    solver.parameters.max_time_in_seconds = 2.0
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    status = solver.solve(model)
    status_name = solver.status_name(status)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {'status': status_name, 'choices': [], 'solverVersion': ortools.__version__, 'approvalReady': False}
    chosen = [(gid, cid, effects, cost) for gid, cid, var, effects, cost, _ in indexed if solver.boolean_value(var)]
    tie_break_complete = False
    if status == cp_model.OPTIMAL:
        model.add(total_cost == sum(cost for _, _, _, cost in chosen))
        tie_break_complete = True
        # Among economically optimal solutions choose the earliest listed option
        # for each obligation, in obligation order. Respect the total time budget.
        for group_vars in group_variables:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                tie_break_complete = False
                break
            model.minimize(sum(index * var for index, var in enumerate(group_vars)))
            tie_solver = cp_model.CpSolver()
            tie_solver.parameters.max_time_in_seconds = remaining
            tie_solver.parameters.num_search_workers = 1
            tie_solver.parameters.random_seed = 0
            if tie_solver.solve(model) != cp_model.OPTIMAL:
                tie_break_complete = False
                break
            selected_index = next(index for index, var in enumerate(group_vars) if tie_solver.boolean_value(var))
            model.add(group_vars[selected_index] == 1)
            chosen = [(gid, cid, effects, cost) for gid, cid, var, effects, cost, _ in indexed if tie_solver.boolean_value(var)]
    balances = [balance + sum(sum(effects[:i + 1]) for _, _, effects, _ in chosen) for i, balance in enumerate(base)]
    return {'status': status_name, 'choices': [{'obligationId': gid, 'choiceId': cid} for gid, cid, _, _ in chosen],
            'costCents': sum(cost for _, _, _, cost in chosen), 'balancesCents': balances,
            'solverVersion': ortools.__version__, 'tieBreakComplete': tie_break_complete, 'approvalReady': False}


def main():
    try:
        problem = json.load(sys.stdin)
        if not isinstance(problem, dict):
            raise ValueError('expected a JSON object')
        print(json.dumps(solve(problem), separators=(',', ':')))
    except (ValueError, TypeError, KeyError) as error:
        print(json.dumps({'error': str(error)}, separators=(',', ':')))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
