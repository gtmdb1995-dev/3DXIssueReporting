# Insight Widget: what we need from the platform admin

*A short brief for our 3DEXPERIENCE platform admin. No programming knowledge needed.*

## What the widget is

The Insight Widget is a **reporting widget for 3DDashboard**. It shows charts, tables and meeting slides
about our **Issues**, **Change Actions** and the **engineering items** they concern. It is one HTML file
that we host on our own web server, like any other in-house widget. It uses no cloud service and loads
nothing from the internet.

## What it does on the platform: reading only

- It **only reads**. It never creates, changes or deletes anything on the platform. Every call it makes is
  an HTTP **GET** to the standard **3DSpace web services** (Issue `dsiss`, Change Action `dslc`,
  Engineering `dseng`), as documented in the R2026x Developer Assistance.
- It runs **as the signed-in user**, with that user's own security context (role, organisation,
  collaborative space). A user sees in the widget only what they can already see in 3DEXPERIENCE.
- It needs **no admin rights, no service account, no write access and no CSRF token**.
- The only thing it stores is the user's own report layouts, as its own widget preferences in 3DDashboard.
- A security review package (code checks, test results, dependency licences) is available on request.

## The calls it makes

All of these are GET requests, relative to our 3DSpace address:

| What for | Path (R2026x documentation) |
| --- | --- |
| Find Issues | `resources/v1/modeler/dsiss/issue/search` |
| Read one Issue | `resources/v1/modeler/dsiss/issue/{id}` |
| Find Change Actions | `resources/v1/modeler/dslc/changeaction/search` |
| Read one Change Action | `resources/v1/modeler/dslc/changeaction/{id}` |
| Find engineering items | `resources/v1/modeler/dseng/dseng:EngItem/search` |
| Read one engineering item | `resources/v1/modeler/dseng/dseng:EngItem/{id}` |
| Find / read a context object | *not known yet, see question 4* |

Each call carries the user's `SecurityContext` header. Searches ask for at most 100 results per page.

## What we would like you to confirm

Short answers are fine. Please **do not send any real data**: names of services, paths and attributes are
all we need.

1. **3DSpace address.** The 3DSpace service address of our **test** environment, for example
   `https://yourcompany-3dspace.example/3dspace` (and later of production).
2. **Release.** Our release and FD level (the widget is built against R2026x FD04). Are the Issue,
   Change Action and Engineering web services available to normal users?
3. **Paths.** Are the six paths in the table above right on our release? If not, which ones differ?
4. **Context objects.** Our Issues and Change Actions belong to a *DSKSystem*, *Design Space Reference*
   or *Manufacturing Space Reference*. Which read-only web service finds these objects and reads one
   (its name, title and type)?
5. **Issue attributes.** Our Issues use the classification **Engineering Main Issue** with the attributes
   `Change_CategoryCCMAttr`, `External_Input_IDCCMAttr`, `Input_MilestoneCCMAttr` and
   `Issue_NatureCCMAttr`. When the Issue web service reads one Issue, **under which names does it return
   these**, and is a `$fields` option needed for them (for example `$fields=customerAttributes`)?
   The same question for our **Escalation** yes/no switch on Issues (and what its real name is).
6. **Change Action attributes.** Our Change Actions use the classification **Engineering Sub Issue**
   with the attributes `Estimated_hoursCCMAttr`, `Notification_CardCCMAttr`, `Spent_hoursCCMAttr`,
   `Sub_Issue_StatusCCMAttr`, `Sub_Issue_TypeCCMAttr` and `SubcontractorCCMAttr`. The same question:
   under which names does the Change Action web service return them when it reads one Change Action,
   and is a `$fields` option needed? Are the hours plain numbers?
7. **Mass.** Which attribute holds the mass of a part, and does the Engineering web service return it?
8. **Dates.** In what format do these services return dates (for example `2026-03-05T10:15:00Z` or
   `3/5/2026 10:15:00 AM`)?
9. **Load.** A report refresh reads each object with its own call, at most 6 calls at a time and at most
   5,000 objects per refresh. Is that acceptable, or do you want lower limits?
10. **Hosting.** Where can we host `widget.html` so 3DDashboard can load it, and how do we register it as
    an Additional App for a small pilot group?

## How you can check a path yourself (5 minutes, read-only)

Sign in to the test 3DEXPERIENCE in a browser, then open in a new tab of the same browser:

`<3DSpace address>/resources/v1/modeler/dsiss/issue/search?$searchStr=<name of an Issue>&$top=5`

- Text starting with `{` that lists the Issue: the path is right.
- *404* or *not found*: the path is different on our release.
- A *security context* error: the path exists. A browser tab cannot send that header; the widget does.

## What happens with your answers

We type your answers into one settings file of the widget. Until every address and path there is
confirmed, the widget **refuses to connect** to the platform and only shows built-in test data. After
that, we first test it on the test environment with a small pilot group.
