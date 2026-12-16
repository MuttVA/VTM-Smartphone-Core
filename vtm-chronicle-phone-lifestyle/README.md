# VtM Chronicle Suite — Phone: Lifestyle

A bills app for the phone, tied to the Bank (Mojave Mutual). Each character has a list of
recurring bills: rent or a mortgage, a car payment, insurance, power and water, a phone plan,
staff, someone on the payroll. On the chronicle date a bill falls due it is taken from the
character's Bank account on its own.

**Not yet tried in a real Foundry game.** Checked with Node tests and on a stand-in phone page.

Needs `vtm-chronicle-phone` and `vtm-chronicle-phone-bank` 0.4.0 or later. Uses the Calendar's
in-game date when `vtm-chronicle-phone-calendar` is on; without it, the real date.

## What players see

- **Cost of living**: the month's total (weekly and yearly bills averaged), their home, the next
  bill due, and their Checking and Savings (or Cash on hand for a Ledger character). Tap the
  balances to open the Bank.
- Bills grouped as Home, Getting around, Phone and services, Fun, People and Other, each with when
  it's due and where it's paid from.
- **You're behind**: anything owed, with Pay now.
- **Recent payments**: what was paid, missed, caught up or forgiven.
- **Add a bill** (+): what it's for, name, who it's paid to, amount, weekly / monthly / yearly, next
  due date, pay from Checking / Savings / Cash, autopay on or off, a note. Tap a bill to change it,
  pause it, cancel it or pay it early. A bill the Storyteller locked can be paid but not changed.

## How bills are paid

- On the due date, autopay draws the bill through the Bank: Checking first, topped up from Savings
  when Checking is short. Autopay never sells investments and never asks for a Resources roll;
  bills are the character's ordinary cost of living. "Pay from Cash" uses the wallet only.
- A payment that doesn't go through (not enough money, or a restricted account) is **owed**, plus a
  late fee (5% by default). Autopay tries an owed bill again once each new day, so it catches up on
  its own once money comes in (payday, a deposit). The player can also Pay now.
- A bill with autopay off becomes owed on its due date and waits for the player to pay it.
- After 2 missed payments on one bill (a setting), the player gets a **Final notice** that says what
  missing it means (eviction notice, repossession, shut-off, staff walking out...), the Storyteller
  gets a toast and a note on their own phone, and `lifestyle.overdue` goes on the Chronicle Wire.
  What actually happens is up to the Storyteller.
- A big jump in the calendar charges at most 12 payments per bill; older ones are skipped.
- Paused bills just move their due date on.
- Autopay runs on the lead GM: when the Calendar's date changes, on load, and once a minute.

## Payday (0.2.1: off unless you set it)

There is no automatic payday unless the Storyteller picks one. On the
Storyteller's Lifestyle page, **Automatic payday** is Off (the Bank's
Payday buttons only) or a day from the 1st to the 28th. On that day of each
in-game month (the Calendar's date), every player character gets their
monthly pay from the Bank, just before that day's bills. If the GM jumps
past the day, it pays once on the first day the clock reaches after it. A
Payday pressed by hand in the Bank that month counts, so nobody is paid
twice. Switching it on never pays on the spot: if the day is already past
this month, the first payday is next month's.

**Monthly pay**: on a character's Lifestyle page the Storyteller can set
their own amount (also on their Bank account page). Empty means the Bank
money table's Income for their Resources; 0 means no pay. Needs Bank 0.4.2
and the Calendar app. The world setting is **Automatic payday** (default Off).

## The Storyteller's side

The GM's own phone lists every player character with their monthly cost and anything overdue, and a
**Draw due bills now** button. Open a character to see their app as they do, plus:

- **Start with this set / Replace with this set**: bills that fit their Resources (2024 Las Vegas
  dollars, invented payees). Locked bills of a kind the set doesn't have are kept.

  | Resources | Set | About a month |
  |---|---|---|
  | 0 | Off the grid: a prepaid phone | $40 |
  | 1 | Getting by: studio, used car | $1,830 |
  | 2 | Comfortable: Summerlin two-bedroom | $2,870 |
  | 3 | Well off: Henderson house | $5,165 |
  | 4 | Wealthy: high-rise condo, leased car, concierge | $15,070 |
  | 5 | Old money: estate in The Ridges, staff, security | $60,900 |

- Lock a bill (the player can pay it but not change it), forgive what's owed, draw one character's
  due bills now, and edit anything.

Settings: Draw bills automatically (on), Late fee percent (5), Missed payments before a final
notice (2).

## Holdings

Holdings 0.2 puts its own bills here: rent, a mortgage, property tax and a business's running
costs, one set per place. They are locked (the player can pay them but not change or cancel them)
and tagged with the place, so selling or losing the place takes them off again. Two missed payments
on a Holdings rent or mortgage bill end in eviction or foreclosure there.

## Under the hood

- A plan is the Actor flag `flags.vtm-chronicle-phone-lifestyle.plan` = `{ bills, log }`. Players
  write their own character's flag; money only moves through the Bank's `api.payBill` (op `bill`,
  run on the lead GM).
- Bill: `{ id, kind, name, payee, amount, every, day, nextDue 'YYYY-MM-DD', autopay, from, paused,
  locked, owed, missed, warned, lastPaid, retried, note, source }`. `source` (0.1.1) tags bills
  another module made, like `holdings:<placeId>`.
- Wire events: `lifestyle.missed`, `lifestyle.overdue`. Bank lines say "Autopay · <bill>".
- `api`: `plan(actor)`, `facts(actor)`, `runNow()`, `today()`, and from 0.1.1 `addBill(actor, bill)`,
  `removeBill(actor, billId)`, `removeBySource(actor, source)`.
- `lifestyle.overdue` carries `data { billId, kind, owed, missed, source }`.
- Tests: `node tests/lifestyle-test.mjs`, `node tests/browser/lifestyle-smoke.mjs` (Playwright +
  handlebars on NODE_PATH).

## Changelog

- **0.2.1** — No automatic payday unless the Storyteller picks a day (Off or the 1st to the 28th, on the Storyteller page or in settings); Monthly pay per character (Bank 0.4.2). Not yet tried in Foundry.
- **0.2.0** — Payday runs itself on the 1st of each chronicle month (Bank 0.4.1 `api.payday`), before the day's bills; Next payday shown. Not yet tried in Foundry.
- 0.1.1 (2026-12-07): bills can carry a `source`; new kinds Property tax and Business running
  costs; `api.addBill`, `api.removeBill`, `api.removeBySource` for Holdings 0.2. Not yet tried in
  Foundry.
- 0.1.0 (2026-12-07): first version.

## Kept out of the Chronicle (0.2.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
