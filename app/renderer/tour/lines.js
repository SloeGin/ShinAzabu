// The welcome tour's agent and terminal text: English in every UI language (never passed through t()).

/** Their agent's name tag once it has a task. */
export const ownSummary = "Build the my_office homepage";
/** Their agent's first reply. */
export const ownReply = "On it. I'll scaffold the my_office homepage with Vite: a header, a short intro and a footer, then start the dev server so you can look.";
/** The question their agent asks in the terminal (the chat cannot read it). */
export const ownQuestion = "Bash command\n  npm install vite --save-dev\n  Add Vite for the homepage's dev server\nDo you want to proceed?";
/** The numbered menu under ownQuestion. */
export const ownMenu = ["Yes", "Yes, and don't ask again for npm install", "No, and tell Akemi what to do differently"];
/** Their agent's last reply, when it finishes off-focus. */
export const ownDone = [
  "## The my_office homepage is ready",
  "",
  "- `index.html`: header, intro and footer",
  "- `src/style.css`: a light theme that follows the system's dark mode",
  "- `package.json`: `npm run dev` starts Vite on http://localhost:5173",
  "",
  "Open the page and tell me what to change.",
].join("\n");
/** The colleague's permission ask (readable: the chat shows its options). */
export const colleagueAsk = "Edit file\n  src/auth/session.js\n  Raise the login timeout from 30 s to 120 s\nDo you want to make this edit?";
export const colleagueAfterYes = "Edited `src/auth/session.js`: the login timeout is now 120 s. Running the auth tests next.";
export const colleagueAfterNo = "OK, I won't touch `src/auth/session.js`. I'll only show you the diff, so you can apply it yourself.";
/** What the message box suggests to send. */
export const suggestedOwnMessage = "Build a simple homepage for my_office";
export const suggestedColleagueMessage = "Raise the login timeout to 2 minutes";
/** The blog agent's past (its name tag: "Draft the release post"). */
export const blogPrompt = "Draft a release post for v0.4";
export const blogReply = "Drafted `posts/v0-4-release.md`: what's new, upgrade notes and thanks to contributors. Tell me if the tone should be more casual.";
