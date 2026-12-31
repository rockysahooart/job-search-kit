# Resume versions

Every resume that goes out is kept as it was sent. A version is never overwritten, so the dashboard can show what changed, which file each company got and what came back.

- A **resume** is one approach, such as `base` or `healthcare`. The user approves it once.
- A **version** is an exact file, such as `base-v2` or `hooli-v1`. It records its parent and what changed.

## First resume

Put the user's real history in `config/profile.json`, using their own resume. Then:

```bash
python3 scripts/cw.py new-iteration base --family base --strategy "Base resume" --name "Base resume"
python3 scripts/resume.py build base-v1 --iteration base --note "First version"
```

Show the user the PDF. After they approve it in chat:

```bash
python3 scripts/cw.py approve-resume base --note "<their words>"
```

The layout is plain on purpose: one column, clear headings, contact details in the body and no graphics. Greenhouse says columns, tables, text boxes, graphics and details in a header or footer can stop its software from reading a resume correctly. If the user's own file has any of those, such as one made in Canva or Figma, tell them before they use it. This is about the file being read properly. Don't say software rejects resumes for their design.

They may prefer their own design. Store that file instead:

```bash
python3 scripts/cw.py new-version base base-v1 --note "Their own design" --pdf resume.pdf --txt resume.txt
```

## Tailored version

Write a small spec with only what changes, then build from the parent:

```json
{
  "summary": "Data analyst who builds dashboards for healthcare teams.",
  "experience": {"acme": "@2,1", "older-job": false},
  "skills": {"Tools": ["SQL", "Tableau"]}
}
```

```bash
python3 scripts/resume.py build hooli-v1 --spec data/hooli.json --iteration base --parent base-v1 --posting <id> --note "Leads with healthcare dashboards"
```

`"@2,1"` keeps bullets 2 and 1, in that order. A list replaces them. `false` leaves the role out. Every word must be true to the profile: change the emphasis, never the facts.

The script refuses a file that runs past one page, and checks that the text can be read back out the way a resume scanner would read it. Look at the PDF too.

## History

```bash
python3 scripts/cw.py resume-log
python3 scripts/cw.py resume-diff base-v1 hooli-v1
python3 scripts/cw.py strategy
```

Judge a version only after enough applications have had time to be answered. A few rejections in the first days say little.

## Cover letters

`python3 scripts/resume.py letter hooli letter.txt` makes a matching PDF. Store what was sent with `cw.py cover-letter <application id> --file letter.txt`.

## Figma

If the user designs resumes in Figma, link the file when registering it: `cw.py new-iteration ... --figma-file KEY --figma-page "Resumes" --figma-node 1:5`. Export the PDF from Figma and store it with `new-version`. The Integrations page links to the file.
