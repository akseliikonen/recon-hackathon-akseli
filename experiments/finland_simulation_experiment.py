"""Run with Python 3.9+. No packages, network calls, or model keys required.

Experiment 1 replays two published bids for Liperi procurement 588687.
Source: https://tarjouspalvelu.fi/Julkiset/AvaaViesTied/30041e6e-4ed1-4de9-b231-2dcec9af5bd2?naytaSelaimessa=False
Experiment 2 is an independent, wholly synthetic private industrial service pilot.
Experiment 3 uses a scripted competitor to test public visibility and timing.
Experiment 4 searches for counterexamples to a plan within stated input ranges.
Its policies stand in for agent decisions so the underlying mechanics can be checked.
Run with --details for each policy in each world.
"""

import argparse
from dataclasses import dataclass
from itertools import product


def liperi_replay():
    # EUR comparison basket, urgent daytime hours, evening/night hours, weekend hours.
    bids = {
        "Suomen LVIS-Huolto": (34517.50, 1, 2, 2),
        "Sähkökonekorjaus Pursiainen": (25418.00, 24, 36, 56),
    }
    minima = [min(column) for column in zip(*bids.values())]
    weights = (85, 5, 5, 5)
    published = {"Suomen LVIS-Huolto": 77.59231, "Sähkökonekorjaus Pursiainen": 85.66467}
    print("Liperi historical replay: calculated / published (both suppliers selected)")
    for name, bid in bids.items():
        score = sum(weight * minimum / value for weight, minimum, value in zip(weights, minima, bid))
        assert abs(score - published[name]) < 0.00002
        print(f"  {name}: {score:.5f} / {published[name]:.5f}")


@dataclass(frozen=True)
class EntryPolicy:
    name: str
    fee_per_job: int
    commitment: str


@dataclass(frozen=True)
class Market:
    partner_coverage: str
    rival_quote: int
    jobs_if_awarded: int


@dataclass(frozen=True)
class Outcome:
    awarded: bool
    missed_service: bool
    contribution: int
    standby_cost: int

    @property
    def meets_entry_goal(self):
        return self.awarded and not self.missed_service and self.contribution >= 0


POLICIES = (
    EntryPolicy("Single partner", 2250, "none"),
    EntryPolicy("Reserve early", 2250, "early"),
    EntryPolicy("Reserve on warning", 2250, "on_warning"),
    EntryPolicy("Lower quote + reserve early", 2050, "early"),
)


def reserve_backup(commitment, observes_warning):
    # The decision sees only the signal delivered by the partner before the deadline.
    if commitment == "early":
        return 3000
    if commitment == "on_warning" and observes_warning:
        return 4000
    return 0


def simulate(policy, market):
    # Both providers offer the required service; the buyer chooses the lower quote.
    # If selected, the entrant discovers whether actual coverage fulfils its promise.
    # The rival quote and eventual call volume are hidden when standby is purchased.
    reserve_cost = reserve_backup(policy.commitment, market.partner_coverage == "early warning")
    if policy.fee_per_job == market.rival_quote:
        raise ValueError("The scenario needs an explicit rule for tied buyer quotes.")
    won = policy.fee_per_job < market.rival_quote
    missed = won and market.partner_coverage != "adequate" and reserve_cost == 0
    # EUR for a 12-week pilot, no VAT or fixed overhead. Recovery is one charge per pilot.
    contribution = -reserve_cost
    if won:
        contribution += market.jobs_if_awarded * (policy.fee_per_job - 1500)
    if missed:
        contribution -= 6000
    return Outcome(won, missed, contribution, reserve_cost)


@dataclass(frozen=True)
class Bulletin:
    day_visible: int
    audience: str
    content: str


def rival_move(bulletins, has_spare_capacity, bid_day):
    # A scripted response hypothesis. Public information about a credible entrant
    # can change the offer. The rival never receives a private quote or a roster.
    observations = tuple(event.content for event in bulletins
                         if event.day_visible <= bid_day and event.audience in ("public", "rival"))
    observed_entry = "local service pilot announced" in observations
    return 2100 if observed_entry and has_spare_capacity else 2500


def visibility_experiment():
    print("\nSynthetic rival: public signal -> quote -> entrant outcome")
    bid_day = 5
    private = Bulletin(2, "entrant and partner", "backup crew reserved")
    public = Bulletin(3, "public", "local service pilot announced")
    late = Bulletin(7, "public", "local service pilot announced")
    examples = [
        ("private reservation", [private], True),
        ("public launch before bid", [private, public], True),
        ("public launch after bid", [private, late], True),
        ("public launch, rival fully booked", [private, public], False),
    ]
    for name, events, capacity in examples:
        quote = rival_move(events, capacity, bid_day)
        outcome = simulate(POLICIES[1], Market("adequate", quote, 4))
        print(f"  {name}: rival EUR {quote}, award {outcome.awarded}, "
              f"entrant contribution EUR {outcome.contribution}")
    assert rival_move([private], True, bid_day) == rival_move([], True, bid_day)
    assert rival_move([private, late], True, bid_day) == rival_move([], True, bid_day)
    assert rival_move([private, public], True, bid_day) < rival_move([private], True, bid_day)


def find_breakpoints():
    # Extend the original grid after evaluation, with separate, explicit stress ranges.
    policy = POLICIES[3]
    baseline = Market("adequate", 2100, 12)
    assert simulate(policy, baseline).meets_entry_goal
    print("\nCounterexample search for the EUR 2,050 quote with early backup")
    for jobs in range(baseline.jobs_if_awarded - 1, 0, -1):
        result = simulate(policy, Market("adequate", baseline.rival_quote, jobs))
        if not result.meets_entry_goal:
            print(f"  First volume failure moving down from 12: {jobs} jobs, EUR {result.contribution}")
            break
    for quote in range(baseline.rival_quote - 1, 1949, -1):
        if quote == policy.fee_per_job:
            print(f"  Rival EUR {quote}: tie; buyer tie rule is unknown")
            continue
        result = simulate(policy, Market("adequate", quote, baseline.jobs_if_awarded))
        if not result.meets_entry_goal:
            print(f"  First definite rival-price failure moving down from EUR 2,100: "
                  f"rival EUR {quote}, contribution EUR {result.contribution}")
            break


def run(details=False):
    liperi_replay()
    markets = [Market(*values) for values in product(
        ("adequate", "early warning", "late warning"), (2100, 2500), (4, 12)
    )]
    # A hindsight benchmark for each world. This is a financial metric only.
    # A decision maker may treat a service breach as an absolute veto.
    best_contribution = [max(simulate(p, market).contribution for p in POLICIES)
                         for market in markets]
    print("\nSynthetic private pilot: 12 deliberately chosen worlds; counts are unweighted.")
    for policy in POLICIES:
        results = [simulate(policy, market) for market in markets]
        count = sum(r.meets_entry_goal for r in results)
        max_regret = max(best - actual.contribution for best, actual in zip(best_contribution, results))
        print(f"{policy.name}: goal {count}/{len(markets)}, "
              f"awards {sum(r.awarded for r in results)}, "
              f"service misses {sum(r.missed_service for r in results)}, "
              f"worst EUR {min(r.contribution for r in results):,}, "
              f"max foregone contribution vs another policy EUR {max_regret:,}")
        if details:
            for market, outcome in zip(markets, results):
                print(f"  {market} -> {outcome}")
        reversed_results = [simulate(policy, market) for market in reversed(markets)]
        assert results == list(reversed(reversed_results))
        assert all(r.contribution == -r.standby_cost for r in results if not r.awarded)
        for coverage in ("adequate", "early warning", "late warning"):
            costs = {r.standby_cost for m, r in zip(markets, results) if m.partner_coverage == coverage}
            assert len(costs) == 1, "Private rival quotes or future volumes changed a prior decision."
    visibility_experiment()
    find_breakpoints()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--details", action="store_true", help="print all 48 outcomes")
    run(parser.parse_args().details)
