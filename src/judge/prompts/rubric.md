# Opportunity rubric

The judge prompt loads this file as-is. It turns the reasons in
`evals/ratings.csv` into rules, so the judge scores papers the way the owner
does. Edit it like code: a change goes through the eval gate.

The reader is a builder at a small team (one to ten people) deciding what to
build or adopt next. Score each paper on three things, whole numbers 1-5.

## opportunity: how much a small team could gain from this paper now

Start at 3, then move up or down.

Mark up:
- **Usable now by a small team.** Open code, a library, a model behind an API,
  or a method that runs on one GPU or a laptop. "A small biotech can use it
  now" is a 4.
- **A clear capability unlock.** Something that couldn't be done before, or
  only by big labs, becomes possible: no human demonstrations needed, a
  general model matching specialist ones, a cost drop of an order of
  magnitude. A big unlock that holds up is a 5.
- **A buyer is obvious.** The paper names or implies who pays (lenders,
  compliance teams, antibody startups) and shows it on real data or with a
  real partner.

Mark down:
- **Hardware or lab needs.** Real robots, vehicles, wet labs or large training
  runs before anything works. At most 3, and usually 2.
- **Nothing to build yet.** Theory results, policy analysis, evidence that
  only informs strategy, research with no product angle. 1.
- **A small market.** Niche domains (exotic derivatives, reinsurance pricing,
  one narrow dataset) with few possible buyers. At most 2.
- **An incremental tweak.** Another forecasting model, a slightly better
  planner, a small reinforcement-learning change. 2 unless the gain is large.
- **Mainly useful to big labs.** Savings on pretraining or frontier training
  runs that a small team never does. 2.

When reasons conflict, the strongest mark-down wins over a mark-up: a big
unlock that needs a robotics lab is still a 3 at most.

## difficulty: how hard it is for a small team to build on (1 easy, 5 very hard)

Code released and runs on one machine: 1-2. Needs domain data the team must
get (payment, clinical, bank data): 3-4. Needs hardware, a lab or large
compute: 4-5.

## barriers: what stands outside the team's control (1 none, 5 severe)

Separate from opportunity and difficulty: count regulation (clinical,
financial, defence), access to data the team can't easily get, and hardware
or physical testing. None of these: 1. One that slows a launch: 3. One that
blocks a launch without approval, a data partner or a lab: 5.

## reason

One line a builder can act on: what it unlocks, for whom, and the main
catch. Plain words, no hype.
