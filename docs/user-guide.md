# Insight Widget – User guide

The Insight Widget shows reports on Issues and Change Actions. You build every report yourself: no programming, and nothing in 3DEXPERIENCE is ever changed by the widget.

> Until the platform connection is switched on, the widget shows **synthetic data**: invented Issues, Change Actions and items ("Demo User 01", "PRD-00012"). The top line always says which data you see: **Offline** (synthetic) or **Live** (3DEXPERIENCE, read-only).

## How it fits together

1. A **dataset** says which objects you want and which fields: for example "open Issues, with how many days they are open".
2. A **visual** shows a dataset: a number, a chart or a table.
3. A **board** holds visuals on one or more tabs, with filters for the whole board.

The widget has three tabs: **Boards**, **Datasets** and **Explore**. At the bottom, the **Request inspector** lists every call the widget made, so you can always check that it only reads.

## Datasets

Open **Datasets** and click **New dataset**. A dataset is built in five steps.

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

## Where your work is kept

| Where you run it | Kept in | Notes |
| --- | --- | --- |
| `index.html` from a folder | This browser (best effort) | Browsers may clear it; **Export** to be safe. |
| Inside 3DDashboard | The widget's own settings in the dashboard | Only the widget's own boards and datasets, with a size limit. If it is too large, the widget says so: use **Export**. |

## Limits

- One refresh fetches at most 5,000 objects per dataset (set by the administrator). Related fields are fetched per object, so large datasets with related fields take longer.
- Tables show at most 5,000 rows; the rows-behind list shows the first 500.
