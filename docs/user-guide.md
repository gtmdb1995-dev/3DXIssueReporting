# Insight Widget – User guide

The Insight Widget shows reports on Issues and Change Actions. You build every report yourself: no programming, and nothing in 3DEXPERIENCE is ever changed by the widget.

> Until the platform connection is switched on, the widget shows **synthetic data**: invented Issues, Change Actions and items ("Demo User 01", "PRD-00012"). The top line always says which data you see: **Offline** (synthetic) or **Live** (3DEXPERIENCE, read-only).

## How it fits together

1. A **dataset** says which objects you want and which fields: for example "open Issues, with how many days they are open".
2. A **visual** shows a dataset: a number, a chart or a table.
3. A **board** holds visuals on one or more tabs, with filters for the whole board.

Normally you see only **Reports**. Tick **Show technical details** (top right) for two more tabs, **Datasets (advanced)** and **Explore**, and the **Request inspector** at the bottom, which lists every call the widget made, so you can always check that it only reads. The widget remembers this setting in this browser.

## The quickest start: pick a question

Click **New board**, then **Add visual**. The widget asks **What do you want to see?** and offers ready-made questions, for example:

- *How many Issues are open?* (one number)
- *Who has overdue Issues?* (bar chart per owner)
- *Which Issues are overdue?* (a list, oldest due date first)
- *Which open Issues have no Change Action yet?*
- *Which Change Actions are late?*, *How much open change work does each person have?*

Click one and the visual is there, finished. Click **Save** to keep the board. To change a visual, click **Build** on it (next section). **Something else: build it myself** gives an empty visual.

## Reports: drag fields, like in Power BI

Click **Build** on a visual (or **Something else: build it myself** under **Add visual**). Every visual in the standard reports (below) is built this way; `docs/demo-script.md` is a 15-minute walkthrough for showing it. A pane opens on the right. While the visual is not finished, a blue line at the top says what to do next.

- **Visual**: the type (Number, Bars, Stacked bars, Line, Donut, List, Cross table; hover a type to see when to use it) and boxes for fields, each with a one-line explanation:
  - *Group by* (or *Rows*, *Slices*): what the bars or rows are, e.g. Maturity State. Dates are grouped by month; change it to day, week, quarter or year.
  - *Show*: what is counted. It starts as **Count of Issue**. A number field put here is added up (change it to average, lowest or highest); another field is counted (each different value once).
  - *Split by colour* / *Stack by* / *One line per*: split each bar or line, e.g. by Priority.
  - *Only include*: which objects count. One click on **Only open**, **Only overdue**, **High priority** or **Created in the last 30 days** does the common ones; a ✓ shows which are on, and a second click switches it off. For your own filter, drag a field here, e.g. *Maturity State is not one of Closed*, *Due Date is before today*, *Created is in the last 7 days*.
  - *Columns* (List): the columns, plus sort and number of rows.
  - **More options** (closed until you open it): Top N, targets, highlights, drill-through (see below).
- **Data**: every field you can use.
  - *What do you want to report on?*: Issue, Change Action, Item, or one of your datasets.
  - Below it are the fields of that object, then the related objects in plain words, e.g. *Change Action that resolves the Issue* or *Item the Issue is reported against*. Objects two steps away (e.g. *Item changed by the Change Action that resolves the Issue*) appear under **More fields**. Search finds a field by any words, e.g. "change action name", and searches all of them. Issues also have the four fields of the classification *Engineering Main Issue*: **Change Category**, **External Input ID**, **Input Milestone** and **Issue Nature**. Change Actions have those of *Engineering Sub Issue*: **Estimated hours**, **Notification Card**, **Spent hours**, **Sub Issue Status**, **Sub Issue Type** and **Subcontractor**.
  - The small tag in front of a field says its kind: *abc* text, *123* number, *date*, *fx* calculated.
  - **Click** a field: it goes to the obvious box, or to the box you chose (click a box's name first). You can also **drag** it onto a box.

An object linked to several others counts once under each of them: a Change Action with a document and a part counts once under *Document* and once under *Part*. The rows behind a bar list each object once. The title follows the fields until you type your own. A visual that still misses a field says which one; the board can still be saved.

"Classic visual from a dataset" still makes visuals on a dataset, as before.

## Datasets (advanced)

Use a dataset when you need your own formula (e.g. *days open*) or a special filter. A saved dataset can then be the root of a report (*Count objects of → Dataset: …*), and its calculated fields appear in the field list.

Open **Datasets (advanced)** and click **New dataset**. A dataset is built in five steps.

1. **Source.** Pick Issue or Change Action. Add conditions, e.g. *Maturity State is not Closed*. Use **Add group** for "this OR that". These conditions are sent with the search, so fewer objects come back.
2. **Related fields.** Follow a relationship, one or two steps: e.g. *Resolved By* (Issue → Change Action), then *Affected Item*. Show the related objects as a **count**, **yes/no**, the **first** value or a **list** of values.
3. **Calculated fields.** A small formula, e.g.
   - `today() - created` (days open)
   - `dueDate < today()` (overdue)
   - `coalesce(closedDate, today()) - created`

   Operators: `+ - * /`, `= != < <= > >=`, `and`, `or`, `not`. Text goes in quotes: `state != "Closed"`.
   Functions: `today, date, days, if, isEmpty, coalesce, year, month, round, abs, min, max, lower, upper, len, contains`. Click **Fields and functions** under a formula box for the list; mistakes are shown while you type.
4. **Keep rows where.** A formula that drops rows, e.g. `caCount = 0` (Issues without a Change Action).
5. **Result.** *Individual rows* (pick the columns) or *Summary*: group by fields (dates per day, week, month, quarter or year) and add values (count, sum, average, lowest, highest, count of different values). A value can have its own condition, e.g. *Count where overdue*, and can be placed in time by another date (e.g. *Closed* by closed date next to *Created* by created date). **Columns per** makes a pivot table with a Total.

Click **Run preview** to see the result, **Save** to keep it, **Export** to save it as a file.

## Boards

Open **Boards**, click **New board** (you need at least one dataset), give it a name.

- **Edit / View**: switch between building and using the board.
- **+ Tab** adds a tab; rename it in the *Tab name* box.
- **Add visual**: choose the dataset, the type and a title.
  - *KPI tile*: one number.
  - *Bar*, *Stacked bar*, *Line*, *Donut*: one grouping (the categories) and one or more values. *Series per* / *Stack by* splits each bar or line by a field, e.g. priority.
  - *Table of rows*: the rows of the dataset, with a sort order and a maximum.
  - *Pivot table*: rows × columns with totals.
  - **Use the dataset's grouping and values** copies the dataset's own summary.
  - **Only rows where** narrows one visual, e.g. `overdue`.
  - **Size**: quarter, third, half or full width. Arrows move a visual left or right.
- **Board filters**: in Edit, choose *Add a board filter…* (e.g. Owner). In View, tick values; every visual whose data has that field follows. A visual says what it is filtered by.
- **Save** keeps the board. **Refresh** fetches the data again.

### Using a board

- **Click a bar, slice or point** (or the value in the **Data** list under a chart): the other visuals on that tab that show the same kind of object are filtered to it, and the **rows behind it** appear below. Click the chip at the top (✕) to clear it. Changing tabs clears it too.
- **Click a row** in that list, or in a table visual, to see its **related objects**: e.g. a Change Action's affected and realized items, or the Issues it resolves.
- **KPI tile**: click the number to see the rows behind it.

### Export

- Each visual: **CSV**, **XLSX** (Excel) and, for charts, **PNG**. Text that a spreadsheet would read as a formula is saved as plain text.
- **Export** on a board saves one file with the board and the datasets it uses. **Import…** loads it again, also on another computer. If a dataset in the file has the same name as a different one you already have, the imported one is added under a new name; yours is never overwritten.
- **PowerPoint** on a board downloads the whole board as a 16:9 deck (`board-name-YYYY-MM-DD.pptx`), for meetings such as the Change Control Board. It is a snapshot: the numbers as of today, with the board filters that are set (cross-filters and drill-throughs are left out). The deck has:
  - a cover with the board name, the date and the filters;
  - per tab, an overview slide with the KPI tiles (with their status word, e.g. "⚠ Warning") and the tab's first one or two charts;
  - every other chart on its own slide, as a picture;
  - every table on its own slides, at most 14 rows per slide and 10 slides per table. Highlighted cells keep their icon. When rows are left out, the last slide says how many: use XLSX for every row.

  Text, tables and KPI tiles can be edited in PowerPoint; charts are pictures.

  **PowerPoint slides** (in **Edit**, under the board filters) sets what goes into the deck, per board:
  - **In the deck**: untick a visual to leave it out of the deck (it stays on the board);
  - **One slide per row** (tables only): after the table, one slide per row, titled with the row's first two columns (e.g. *CA-000123 – Replace Flange*) and listing the other columns as *Field | Value*; highlighted values keep their icon. *At most* limits the number of these slides (default 30);
  - **Rows per table slide** (5–20, default 14) and **Slides per table at most** (1–30, default 10).

  Settings for a visual that you delete are removed with it. In a board file the settings are the `deck` block; there you can also choose other title columns (`"title": ["name", "title"]`).

## Standard reports

Under **Team reports** (left) are seven standard reports. Open one, click **Copy to my reports**, and change the copy into your own setup (add or remove visuals, tabs and filters, save it under your own name).

| Report | For | What is in it |
| --- | --- | --- |
| **Change Control Board** | the CCB meeting | Change Actions waiting for approval (the agenda), approved but not complete, late, high severity; open Change Actions by state and severity and per context; impact: the items they change and the Issues they resolve. Filters: Severity, Maturity State. **PowerPoint:** one slide per Change Action on the agenda; the long item table is left out of the deck. |
| **Escalations** | the escalation meeting | Open Issues with the **Escalation** switch on whose due date has passed: how many, average days overdue, per owner (by priority) and per context, and the list with days overdue (over 14 days ⚠, over 30 ⛔) and the Change Action that resolves each (⚠ when there is none). Also: escalated Issues not due yet. Filters: Priority, Owner. **PowerPoint:** one slide per escalated Issue. |
| **Project Management** | project leads | Open and overdue Issues, open and late Change Actions, the Issue burn down per week, Issues created per month, open Issues per context and per milestone review; a *Risks* tab with the overdue lists and Issues without a Change Action. Filter: Priority. |
| **Teamleaders** | team leads | Open and overdue work per person (Issues per owner, Change Actions per responsible, by state), owner × priority; a *Follow up* tab with overdue Issues, Issues waiting to be assigned and late Change Actions. Filters: Owner, Responsible. |
| **Engineers** | everyone, for their own work | Tick **yourself** under *Owner* and *Responsible*: your open and overdue Issues and Change Actions, listed by due date (overdue dates marked), and the items they involve. |
| **Burn down per context** | anyone following a system or space | How many Issues and Change Actions are still open, week by week, per context type and per context (one tab each for DSKSystem, Design Space Reference and Manufacturing Space Reference), and what is open now per context and state. Filter on **Maturity State** and on yourself (Owner, Responsible) to see what *you* still have to do in those states. |
| **Milestone reviews** | review preparation | Issues per value of the classification attribute **Input Milestone** (formerly *Milestone Review*), by state; what is still open per review over time; Issues without a review. A tab each for **PDR** and **CDR**. Other values of the attribute appear on the *All reviews* tab and in the *Input Milestone* filter by themselves; for a tab of its own, copy the report and add a tab like the PDR one. |

### Burn down

A **Burn down** visual (type *Burn down* in the report editor) shows how many objects were still open at the end of every day, week or month, up to today. An object counts as open from its start date (*Work starts on*, normally Created) until its done date (*Work is done on*: Closed Date or Completed Date). Put a field in **One line per** (e.g. *Context › Name*) for a line per value. Click a point for the objects that were still open then.

## Team reports

Under **Team reports** (left) are the standard reports above and reports your administrator prepared. They open **read-only**: you can filter, click and export, but not change them. **Copy to my reports** makes your own copy, which you can change and save; the team report itself stays as it is. Reports marked **Draft** appear only with **Show drafts**. A team report with a problem (e.g. a field that does not exist on this platform) shows how many; hover to read them.

## More options: Top N, targets, highlights, drill-through

In the report editor, **More options** under the boxes offers what fits the visual:

- **Show top N** (bar, stacked bar, donut): the N largest categories, the rest together as **(other)**. Clicking (other) works like any bar.
- **Target** (KPI): say whether lower or higher is better, and from which value the tile shows **⚠ Warning** or **⛔ Critical** (✓ On target otherwise).
- **+ Highlight cells** (table): e.g. *Due Date · is before today · ⛔ Critical*. The cell of that field gets the icon and a colour; a rule on a field that is not a column marks the first cell of the row.
- **Click opens** (charts): pick another tab. A click on a bar then opens that tab with **exactly the objects behind the bar**; the chip at the top says so, and **← Back** returns.

## Show only one visual (Pin)

On a saved report, **Pin** on a visual makes this widget show only that visual (with the report's filters). Use it to build a 3DDashboard from several small Insight widgets, each pinned to a different visual. **Show the full report** undoes it. The pin is kept with your reports.

## Checks on import

**Import…** checks the file against the platform's object types and fields. Problems are listed under the message, with a suggestion where possible, e.g. *unknown field "stat" (did you mean "state"?)* or *the value "Hgh" does not exist (did you mean "High"?)*. The file is imported anyway, so you can fix it in the editor.

## Where your work is kept

| Where you run it | Kept in | Notes |
| --- | --- | --- |
| `index.html` from a folder | This browser (best effort) | Browsers may clear it; **Export** to be safe. |
| Inside 3DDashboard | The widget's own settings in the dashboard | Only the widget's own boards and datasets, with a size limit. If it is too large, the widget says so: use **Export**. |

## Limits

- One refresh fetches at most 5,000 objects per dataset (set by the administrator). Related fields are fetched per object, so large datasets with related fields take longer.
- Tables show at most 5,000 rows; the rows-behind list shows the first 500.
