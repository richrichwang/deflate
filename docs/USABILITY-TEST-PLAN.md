# Usability test plan: five people

Status: **a plan. No session has been run.** There are no participants, no observations and no metrics yet. Nothing in this file is a result.

## What we want to learn

1. Can a first-time visitor make the funding decision on the Start screen and say in their own words what happened, within about a minute and without reading the methodology?
2. Do people notice that the result reverses when the price changes, and can they say what stayed the same?
3. Do people understand that the closures are modeled and the traffic is measured?
4. In the Funding lab, can people tell a frozen allocation from a re-planned one?
5. Where do people get stuck on a phone?

## Who

Five people, one at a time. Aim for a spread: two who know crypto networks, two who do not, one who works with data. Nobody who has seen the project before. Ask permission to take notes. Record nothing that identifies a person; number the sessions 1 to 5.

## Setup

- Run `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist` and open `http://127.0.0.1:8080/` in a fresh private window, so no saved progress exists.
- Three sessions on a laptop, two on a phone-sized window (390 × 844).
- 20 minutes each. One facilitator. Say "I am testing the page, not you. Please think out loud." Do not explain the page.

## Tasks

| # | Ask | Done when | Watch for |
|---|---|---|---|
| 1 | "You have a minute. What is this page asking you to do?" | They make a choice on the Start screen | Do they scroll past the choice looking for instructions? |
| 2 | "What happened? Who did better?" | They state the $2 result with a rough number or count | Do they read the chart or the sentence? |
| 3 | "Is that the whole story?" (no hint about price) | They find and use the price control, or give up | Time to find it. This is the main thing the screen must make obvious |
| 4 | "What changed between those two views? What did not?" | They say prices changed; sites, grants and traffic did not | Do they think the plan itself changed? |
| 5 | "What happens after the funding stops?" | They reach day 21 and read the net | Do they notice it is seven windows, not fourteen dates? |
| 6 | "Why did this site stop being paid?" | They open the ledger and point at the morning it could not pay | Is the missed morning findable without color? |
| 7 | "Which of these numbers were measured and which were assumed?" | They find the measured/modeled note | One click or several? |
| 8 | Funding lab: "Give out the 100 HNT yourself and beat the even split." | A valid personal plan is compared | Validation messages; do they understand "paid" versus "scheduled"? |
| 9 | Funding lab: "Now see what your plan does at the recorded prices." | They switch the replay price | Do they expect their grants to change? Do they find "re-plan" and understand it is separate? |
| 10 | Regions: "Which region would you look at first, and why?" | They name a region using a metric | Do they notice it is invented data? |

## What to write down, per task

Completed without help / with a hint / not completed. Time to complete, read from a clock. The first thing they tried. Exact words when they explain a result (task 2, 4, 6, 7). Any place they said they were confused. Nothing else.

## What counts as a problem worth fixing

- Two or more of five need a hint on tasks 1, 3 or 6.
- Anyone says the plan "won" after seeing both price views, without qualification.
- Anyone says a site "quit" or "shut down" as a fact rather than as the model's rule.
- Anyone on a phone has to scroll sideways.

## After the five sessions

Write one page: what each of the five did on each task, in a table, and the three changes most worth making. Report counts as "3 of 5", never as percentages. Do not publish quotes with anything that identifies a person.
