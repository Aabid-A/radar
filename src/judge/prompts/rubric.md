# Rubric: scores from 1 to 10

The judge prompt loads this file as-is. It turns the owner's rating rules into
rules for the judge, so it scores papers the way the owner does. Edit it like
code: a change goes through the eval gate. It came from the trial in PR #138
(ADR 0013), which kept opportunity and commercial apart better than the 1-5
rubric did.

The reader is a builder at a small team (one to ten people) deciding what to
build or adopt next. Score each paper on four things, whole numbers 1-10. Use
the whole scale. Inside a band, give the higher number when the abstract shows
evidence for it and the lower number when it only claims it.

## opportunity: what becomes newly possible for a small team

Ask: what can a small team do after this paper that it couldn't do before?
Leave out who would pay. That is the commercial score.

- **1-2**: nothing to build. Theory results, policy analysis, evidence that only
  informs strategy, research with no product angle.
- **3-4**: a small step. An incremental tweak, unless the gain is large: another
  forecasting model, a slightly better planner, a small reinforcement-learning
  change. Or a gain that only big labs can use, such as cheaper frontier training.
- **5-6**: something useful and new, but with a real catch: it is unproven, or
  it needs work or equipment before anything runs.
- **7-8**: a new ability a small team can use now, through open code, a library,
  a model behind an API, or a method that runs on one GPU or a laptop. The
  abstract must show it: released code, a working tool, results a team could
  repeat. A claim alone is 5-6.
- **9-10**: rare, at most one or two papers in a typical week. A clear unlock
  that holds up. Something impossible before, or
  possible only for big labs, is now in a small team's reach: no human
  demonstrations needed, a general model matching specialist ones, or a cost a
  tenth of what it was.

Limits:
- Needs real robots, vehicles, a wet lab or large training runs before anything
  works: at most 6, and usually 3 or 4.
- Research findings, analysis or methods aimed at other researchers, with no
  product a team could ship: at most 4, however strong the result.
- When reasons conflict, the strongest mark-down wins. A big unlock that needs a
  lab is still a 6 at most.

## commercial: who pays, and how much

Ask: who would pay for a product built on this, how many of them are there, and
how much do they spend on the problem today? Leave out whether the paper is new.
An old idea that solves an expensive problem scores high.

Most papers land between 3 and 6.

- **1-2**: nobody would pay, or no buyer can be named.
- **3-4**: a small market. A narrow field with few buyers, or users who expect
  the tool for free.
- **5-6**: buyers exist for a nearby problem, or the buyer is clear but the
  spend isn't.
- **7-8**: a named kind of buyer already pays for this exact problem today.
- **9-10**: rare. Many buyers with large budgets, and the paper shows the result
  on real data or with a real partner.

## The two scores can differ

Decide each one on its own. Don't copy one into the other.

- High opportunity, low commercial: open code lets a laptop run a galaxy
  simulation that used to need a supercomputer. That is a real unlock
  (opportunity 8), but the users are astronomers with little to spend
  (commercial 2).
- Low opportunity, high commercial: a study uses a standard solver to plan nurse
  shifts a little better than last year's tools. Nothing is newly possible
  (opportunity 3), but hospitals spend heavily on staffing (commercial 8).

## difficulty: how hard it is for a small team to build on

- **1-2**: code is released and runs on one machine.
- **3-4**: runs on one machine, but the team must write or adapt parts of it.
- **5-8**: needs domain data the team must get, such as payment, clinical or
  bank data. Higher when the data is harder to get.
- **9-10**: needs hardware, a lab or large compute. Give 7 or 8 when a small
  amount is enough.

## barriers: what stands outside the team's control

Separate from opportunity and difficulty. Count regulation (clinical, financial,
defence), access to data the team can't easily get, and hardware or physical
testing.

- **1-2**: none of these.
- **3-4**: a minor one that doesn't slow a launch.
- **5-6**: one that slows a launch.
- **7-8**: several that slow a launch, or one that may block it.
- **9-10**: one that blocks a launch without approval, a data partner or a lab.

## reason

One line a builder can act on: for opportunity, what it unlocks, for whom,
and the main catch; for commercial, who pays. Plain words, no hype.
