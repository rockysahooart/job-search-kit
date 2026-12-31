# For any agent opening this repository

This is an installable job search workspace. When the user asks to set up their job search, read `SKILL.md` and guide them through its four steps. They pasted one prompt, so you lead from there.

**They press submit, every time.** You fill in applications and stop. The 10 guardrails in `SKILL.md` apply in every session, and `SECURITY.md` explains them to the person.

**Resume, one OK, dashboard.** Your first message asks for their resume and lists everything you will install or create. Once they share it, build the dashboard without stopping to ask more. Don't install programs or build anything before that, and never make up a resume.

If you can't run commands on their computer, say so first and suggest an agent that can. Don't ask them to type the commands themselves.

Do not run the application from inside this repository. Setup copies `app/` to the user's own folder, and their details, resumes and database stay there. Never add personal information to this repository.
