# Fifth Barrel experience review

## Evidence and scope

The first gathering surfaced friction while entering, storing and reading tasting notes. Members also want to see who is looking for each bottle. This review combines that feedback with a walkthrough of the source. It uses synthetic data. No production records, interviews, analytics or live usability sessions were available. Recommendations below are hypotheses until tested with members.

## What to improve first

| Priority | Moment | Friction and likely consequence | Decision and status |
| --- | --- | --- | --- |
| 1 | Scoring a pour on a phone | The only required judgment came after four sections and 24 optional intensity choices. Members can feel responsible for filling them all in. | Implemented a score picker, half-point field and one optional note. Date and identity are prefilled. Details remain editable. |
| 1 | Tasting independently | The group average appeared before the first sip. | Flight shows the signed-in member’s score. Group scores live in Results. Members can still open Results at any time. |
| 1 | Comparing a flight | The full matrix competed with the next pour and required horizontal scrolling. | Results lists one summary per pour in serving order. Open a pour to read individual notes. The full table stays available on demand. |
| 1 | Finding a memory | An ungrouped card per member per pour repeats the same bottle and event. Five pours and 12 people create 60 cards. | Journal groups by event and pour. Search across events, names, tasting text and descriptors. Home opens a member-filtered journal. |
| 1 | Remembering a bottle | A wanted bottle could be mistaken for owned inventory. | Society wishlist groups picks by name and release. Each pick belongs to its author. Members can copy the bottle without copying another person’s note or price. |
| 2 | Hosting | Removal controls sit next to routine actions. Deleting an event loses its grouping. | Follow up with a host management menu and an archive action that preserves event identity. Keep destructive actions confirmed. |
| 2 | Adding a cabinet bottle | Photo, scanner, catalog, ownership, ratings and notes compete in one long form. | Prototype a name-first form. Offer camera and lookup beside the name, with purchase, photo and rating sections optional. Keep source verification before accepting suggestions. |
| 2 | Moving between pages | A large welcome panel pushes active events down. Navigation competes with account controls on phones. | Shorter navigation labels implemented. Test a resume-flight shortcut above the welcome panel and larger touch targets on small phones. |
| 2 | Signing in and joining | A first-time member needs to recognize the private invitation flow and recover from an expired link. | Test an expired invitation and provide a clear route back to the host. |
| 3 | Growing history | The state response still transfers every tasting. A collapsed journal reduces visible clutter but does not reduce transfer size. | Measure response size and rendering time at 500 and 5,000 notes before adding paginated summaries and detail loading. |

## Where information belongs

- A tasting belongs to a member and a pour. Keep the score, optional quick note, occasion, stage notes and structured ratings together. A score edit retains collapsed fields. Missing ratings remain distinct from zero.
- Archived records without a pour link remain searchable. They are grouped by date and recorded identity, which cannot recover the original event if the link was already deleted.
- Cabinet notes describe the physical bottle. They remain separate from a tasting. A future bottle timeline should link by bottle ID and avoid guessing from similar names.
- The wishlist stores each member’s name association, bottle, release, optional target price and note in a separate table. The price and note are society-visible, including in exports. Exact spelling differences can split a group. An unrevealed sample has no wishlist shortcut.
- Results show the arithmetic mean of recorded scores. A shared descriptor needs at least two members rating it 3/5 or above. Each person counts once across stages. Show at most three, ordered by count. This is a display convention to test. It does not interpret written notes or replace the detailed comparison.

## Validation at the next gathering

Ask a host, a first-time taster and a returning member to work independently on their phones. Use a test event and avoid collecting personal note content. Record time, wrong turns, requests for help and whether the action succeeded. Ask what they expected after each task.

| Scenario | Proposed success criterion |
| --- | --- |
| Score a sample and leave a short impression | Save without coaching in 15 seconds, without opening flavor details. |
| Change an 8 to 8.5 after entering a zero and a stage note | Reopen and verify both values and the untouched blanks. |
| Identify the highest group score and explain one disagreement | Find scores and member comments in 30 seconds without opening the matrix. |
| Retrieve a note from an earlier night using a remembered word | Locate the right event, pour and author in 20 seconds. |
| Two members want the same release | Both names appear together. Removing one pick leaves the other and the cabinet unchanged. |
| Host a blind tasting and reveal a pour | No identity shortcut before reveal. Confirm the score, note and sample label survive. |

Before release, run the browser tests at mobile and desktop sizes. Check 320px width, keyboard-only operation, focus return after dialogs, screen reader labels, 200% zoom, long names, slow refresh and a failed save. Confirm the group understands who can see their notes. Ask which details they would miss if hidden. Record the answers before changing defaults.

## Phone tasting pass

The primary path is Start tasting → score → optional words → Save & next. A score alone takes two taps once the sheet is open. The last unrated pour offers a single save action. Continue tasting returns to the first unrated pour. Save & next follows serving order, wraps around and skips completed pours. It is available only for personal entries from Flight.

Quick words are editable text, separate from structured intensity ratings. The score input supports decimal entry and a half-point toggle. The tasting sheet scrolls independently from its actions. Hosts can still choose another member in Details.

Unsubmitted drafts stay in session storage in the same tab. They are scoped by member and tasting, invalidated if the original entry or bottle identity changes, ignored after 12 hours and removed on successful save or sign-out. This is recovery assistance, not offline submission. A failed save leaves the form open. A successful save followed by a failed refresh asks the user to refresh.

Phone validation checklist

1. Run the mobile Playwright test in e2e/events.spec.js. It checks four portrait widths (320, 375, 390 and 430 pixels), touch targets, draft recovery, saved scores and the final pour.
2. On Safari and Chrome on physical phones, type a long note, correct a typo and save. Confirm actions stay visible when the keyboard appears. Repeat with large text and VoiceOver or TalkBack.
3. Rotate the device, lock and unlock mid-entry, switch tabs and return. Reopen a draft in the same tab. Check a blind reveal while a member has a draft.
4. Ask a first-time member to score three pours without coaching. Observe accidental taps and hesitation. Check whether quick words influence what members report. If so, test a collapsed word list for blind tastings.
