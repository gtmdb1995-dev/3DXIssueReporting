# Insight Widget – User guide

The Insight Widget shows reports on Issues and Change Actions. You build every report yourself: no programming, and nothing in 3DEXPERIENCE is ever changed by the widget.

> Until the platform connection is switched on, the widget shows **synthetic data**: invented Issues, Change Actions and items ("Demo User 01", "PRD-00012"). The top line always says which data you see: **Offline** (synthetic) or **Live** (3DEXPERIENCE, read-only).

## How it fits together

1. A **dataset** says which objects you want and which fields: for example "open Issues, with how many days they are open".
2. A **visual** shows a dataset: a number, a chart or a table.
3. A **board** holds visuals on one or more tabs, with filters for the whole board.

The widget has three tabs: **Reports**, **Datasets (advanced)** and **Explore**. At the bottom, the **Request inspector** lists every call the widget made, so you can always check that it only reads.

## Reports: drag fields, like in Power BI

Open **Reports**, click **New board**, then **Add visual**. In the offline (synthetic data) version, **Demo report** opens a ready-made report built this way; `docs/demo-script.md` is a 15-minute walkthrough for showing it. A pane opens on the right:

- **Visual**: the type (KPI, Bar, Stacked, Line, Donut, Table, Matrix) and boxes for fields:
  - *X-axis* (or *Rows*, *Slices*): what the bars or rows are, e.g. Maturity State. Dates are grouped by month; change it to day, week, quarter or year.
  - *Values*: what is counted. It starts as **Count of Issue**. A number field dropped here is summed (change it to average, lowest or highest); another field is counted (each different value once).
  - *Legend* / *Stack by* / *One line per*: split each bar or line, e.g. by Priority.
  - *Filters on this visual*: e.g. *Maturity State is not one of Closed*, *Due Date is before today*.
  - *Columns* (Table): the columns, plus sort and number of rows.
- **Data**: every field you can use.
  - *Count objects of* says what is counted: Issue, Change Action, Item, or one of your datasets.
  - Below it are the fields of that object, then the objects reached through relationships, e.g. *Change Action (Issue → Resolved By)* or *Item (Issue → Resolved By → Affected Item)*. Search finds a field by any words, e.g. "change action name".
  - **Drag** a field onto a box, or **click** it: it goes to the box you chose (click a box's name), or to the obvious one.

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

## Team reports

Under **Team reports** (left) are reports your administrator prepared. They open **read-only**: you can filter, click and export, but not change them. **Copy to my reports** makes your own copy, which you can change and save; the team report itself stays as it is. Reports marked **Draft** appear only with **Show drafts**. A team report with a problem (e.g. a field that does not exist on this platform) shows how many; hover to read them.

## Format: Top N, targets, highlights, drill-through

In the report editor, the **Format** box under the wells offers what fits the visual:

- **Show top N** (bar, stacked bar, donut): the N largest categories, the rest together as **(other)**. Clicking (other) works like any bar.
- **Target** (KPI): say whether lower or higher is better, and from which value the tile shows **⚠ Warning** or **⛔ Critical** (✓ On target otherwise).
- **+ Highlight cells** (table): e.g. *Due Date · is before today · ⛔ Critical*. The cell of that field gets the icon and a colour; a rule on a field that is not a column marks the first cell of the row.
- **Click opens** (charts): pick another tab. A click on a bar then opens that tab with **exactly the objects behind the bar**; the chip at the top says so, and **← Back** returns.

## Show only one visual (Pin)

On a saved report, **Pin** on a visual makes this widget show only that visual (with the report's filters). Use it to build a 3DDashboard from several small Insight widgets, each pinned to a different visual. **Show the full report** undoes it. The pin is kept with your reports.

## Spaces: parts against their intended space

The **Spaces** tab compares the logical design with the physical design. In the logical design every part has an *intended space* (the Design Space Reference) and an *intended part* (the catalog part). The tab shows, per logical part:

| Status | Meaning |
| --- | --- |
| Placed in intended space | The implemented physical part sits under a volume of its intended space. |
| Wrong space | It sits under a volume of another space. |
| Placed, under no volume | It is placed, but there is no volume between it and its system. |
| Implement relation missing | A physical part with the same identifier exists, but the implement relation is not there. |
| Not placed | There is no physical part yet. |
| No intended space | The logical part has no space assigned. |

Click a tile or a cell of the *Parts per intended space* table to list those parts. **CSV** exports the list.

**Space demo** (on the Reports tab, offline) opens a ready-made report on the same data, built from fields like any other report, so you can change and save it: the logical design, the physical placement (including a table of *intended space × actual space*: the diagonal is placed correctly, the rest is in the wrong space) and the parts still to place.

**Drag to the native client.** For a part that is not placed, drag the intended catalog part (marked ⠿) into the native client and drop it under the volume shown in *Drop under*. The widget only hands over which part it is; the native client inserts it under your own account. The widget itself never changes data.

## Checks on import

**Import…** checks the file against the platform's object types and fields. Problems are listed under the message, with a suggestion where possible, e.g. *unknown field "stat" (did you mean "state"?)* or *the value "Hgh" does not exist (did you mean "High"?)*. The file is imported anyway, so you can fix it in the editor.

## Where your work is kept

| Where you run it | Kept in | Notes |
| --- | --- | --- |
| `index.html` from a folder | This browser (best effort) | Browsers may clear it; **Export** to be safe. |
| Inside 3DDashboard | The widget's own settings in the dashboard | Only the widget's own boards and datasets, with a size limit. If it is too large, the widget says so: use **Export**. |

## Limits

- One refresh fetches at most 5,000 objects per dataset (set by the administrator).
- The widget only uses data that is in the platform's search index. Attributes that are not indexed are not offered.
- Classification attributes (from a class attached to an object) can be used like other fields. Those that are not indexed are read per object, so a report that uses them works on at most 500 objects (set by the administrator); with more, it asks you to add a filter. In Explore they are off by default and marked "(classification, not indexed)".
- A report loads only the tab you open, and keeps what it loaded for a few minutes: switching back to a tab is instant. **Refresh** asks the platform again; it can be used once a minute.
- Tables show at most 5,000 rows; the rows-behind list shows the first 500.
