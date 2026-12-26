# Google Chat for Shin Azabu

New messages from your own Google Chat (spaces, group chats and direct messages) show in the office's inbox and as
sheets on the fax in the near corner, and a panel lets you read and reply as yourself. No agent ever sees or sends
these messages. Read state is Google's own: what you read in the panel becomes read in Chat everywhere, and what you
read on your phone stops being unread in the office.

You need a Google Workspace account and your own OAuth client: the steps below take about fifteen minutes. The mod
format itself is described in [docs/mods.md](../../../docs/mods.md).

## 1. Google Cloud setup

1. Create a project under your organisation in the Google Cloud console.
2. Enable the **Google Chat API** and the **People API** (APIs & Services → Library).
3. Open **Google Auth Platform**: audience **Internal**, and add these scopes (Data access → Add scopes):
   - `https://www.googleapis.com/auth/chat.spaces.readonly`
   - `https://www.googleapis.com/auth/chat.memberships.readonly`
   - `https://www.googleapis.com/auth/chat.messages`
   - `https://www.googleapis.com/auth/chat.users.readstate`
   - `https://www.googleapis.com/auth/directory.readonly`
4. Create a **Desktop app** client (Google Auth Platform → Clients → Create client → Desktop app), download its
   JSON and save it as `data/client_secret.json` in the mod's folder (step 2 below says where that is).
5. Fill in the **Chat API Configuration** (APIs & Services → Google Chat API → Configuration): a name, an avatar URL
   and a description, with the interactive features turned **off**. The Chat API refuses calls from a project whose
   configuration is empty.
6. If Google's sign-in page says the app is **blocked by your administrator**: your Workspace limits which apps may
   use Google data. An administrator opens Admin Console → Security → Access and data control → API controls → Manage
   third-party app access, and trusts the client ID from step 4.

## 2. Install

1. Copy this folder to `~/.config/shinazabu/mods/google-chat/` (or `$SHINAZABU_CONFIG_DIR/mods/google-chat/`;
   Settings → Mods → "Open mods folder" opens it). Put `client_secret.json` in its `data/` folder.
2. Settings → Mods → **Rescan**, then turn Google Chat on and confirm what a mod can do.
3. Give it the **near** area in its row.
4. Click the fax (or the reception computer) to open the panel, and choose **Sign in with Google**. Your browser opens
   Google's consent page; after you allow it, the tab says it can be closed.

## What it keeps

- `data/client_secret.json`: your OAuth client (you put it there).
- `data/token.json`: the refresh token only, readable by you alone (mode 0600).

Nothing about your messages is written to disk: they stay in memory and are synced again from Google after a restart.
Logs (Settings → Mods) hold counts, statuses and error codes only, never names, text or tokens. Never commit `data/`;
the repository ignores it.

**Sign out** (at the bottom of the conversation list) revokes the token at Google, deletes `data/token.json`, and
clears the inbox and the unread count.

## In the panel

- The list has two sections, **Direct messages** (group chats too) and **Spaces**. Each has half the height and
  scrolls on its own; a heading folds its section and leaves the height to the other. A search looks in both.
- Keys on the list: Tab goes round the search box, the first heading, its rows, the second heading, its rows (Shift+Tab
  the other way). Enter folds on a heading. In a section's rows ↑ / ↓ and Page Up / Page Down move, Enter opens.
- The bell by a Space's name mutes it: only messages that mention you (*@all* does not) then count as unread, show in
  the inbox, move the fax and notify. The rest still arrive, and opening the Space marks them read. Muted Spaces are kept
  in `data/muted.json` on this computer; Google Chat's own mute is separate, neither read nor changed. Signing out keeps
  them.
- Replies in a thread are folded under its first message, which says how many there are; click that line to read them and
  to reply. Replies that came since you last opened the thread are marked as new until you do (or close the panel).
  Point at a first message for **Reply in thread**. It is offered in Spaces that have threads, and in direct messages and
  group chats, where Google does not say whether it works: when Google puts such a reply in the conversation instead, the
  panel says so and offers it there no more until you sign in again or the mod restarts.
- **Quote** (the ” by a message) puts a message over the field, and it goes with what you write; × or Esc takes it away. A
  reply in a thread is quoted in that thread (Chat allows it nowhere else). Click a quoted message to go to it.
- Point at a message to react to it; click a reaction to add or take away your own. Custom emoji are shown by name only.
- Pictures uploaded to Chat and GIFs show in the conversation; click one to enlarge it. PNG, JPEG, GIF and WebP up to
  10 MB. Anything else, and files in Drive, are buttons that open in your browser.
- Drag pictures onto the chat, or paste one, to attach them: they wait over the field until you send. Dropped on an open
  thread they go into it. PNG, JPEG, GIF and WebP, 20 MB each, 10 a message.

## How it works

Every 15 seconds the mod asks Google which conversations changed, and reads only those, and the one you are looking at
(a reaction or an edit does not count as a change of its conversation). When Google answers 429 or
5xx, or the network is down, it waits 30 s, 60 s, 120 s, 240 s, then 5 minutes between tries, and goes back to
15 seconds after a success. A direct message, or a message that mentions you, also raises a system notification
(not your own messages, and not the conversation you have open in a visible panel); clicking it opens that
conversation. Messages are marked read only while the panel is visible and shows that conversation.

Uploaded pictures come from Google. GIFs are fetched from where Chat has them, without your sign-in and only from Tenor,
Giphy and googleusercontent.com; those hosts see your address, as they do when you open Chat. Up to 50 MB of pictures
are held in memory, none on disk.

## When something is wrong

What the panel says, and what to do:

| The panel says | Meaning |
|---|---|
| The client file is missing, with a path | `client_secret.json` is not at that path. Save the Desktop client's JSON there (step 1.4), then reopen the panel. |
| The client file is not usable: *not JSON* | The file is not the JSON Google gave you. Download it again. |
| … *not a Desktop app client* | The client is of another type (a Web client, say). Create a Desktop app client. |
| … *no client_id or client_secret* | The file is cut short or edited. Download it again. |
| … *cannot be read* | The file exists but cannot be opened (permissions). |
| Sign in with Google, with *access_denied* | You (or your administrator's policy) refused the consent page. See step 1.6. |
| … *invalid_grant* | Google no longer accepts the saved sign-in: revoked, expired, or your password changed. Sign in again. |
| … *timeout* | The consent page was not finished within 5 minutes. Sign in again. |
| … *state mismatch* or *no code* | The browser came back with an answer that does not belong to this sign-in. Sign in again. |
| … *no refresh token* | Google gave no long-lived token. Remove the app at myaccount.google.com → Security → Third-party access, then sign in again. |
| … *unauthorized* (or another code) | Google refused the client or the token (a deleted client, a removed scope). Check steps 1.3 and 1.4. |
| Offline, with a code | Google cannot be reached right now (network, 429, 5xx). The mod keeps trying with the waits above. |
| An error: *403* (or another 4xx code) | Google Chat refused to list your conversations: the Chat API is not enabled (step 1.2) or its Configuration is missing (step 1.5). The mod keeps asking every 15 seconds and shows your conversations once it answers. |
| An error: *noIdentity* | You are signed in, but the mod could not tell which Chat user you are, so nothing syncs. It asks the People API for your own id first; when that is refused, it looks for the one person common to your direct messages, which needs at least two DMs with different people. Check that the People API is enabled (step 1.2); with fewer than two DMs, start a DM with a colleague. Then sign out and sign in again. |

Lines in Settings → Mods:

- `google-chat: no client file …`, `google-chat: the client file is not usable (…)`: as in the table.
- `google-chat: sign-in failed (…)`, `google-chat: signed out by Google (…)`: the reason codes in the table.
- `google-chat: people/me refused (…); finding the id from DM members`: the People API refused to give your own id
  (an API not enabled, say); the mod reads the members of up to 5 of your DMs instead.
- `google-chat: could not tell who is signed in (…); again in N s`: Google or the network failed; tried again.
- `google-chat: could not tell who is signed in (…); not tried again`: the *noIdentity* error above.
- `google-chat sync: … answered 403`, steady for every conversation: an API is not enabled (step 1.2) or the Chat API
  Configuration is missing (step 1.5).
- `google-chat: spaces.list refused (…); see README.md`: the *403* error above.
- `google-chat sync: round failed (…)`, `… a conversation failed (…)`, `… next in N s`: Google or the network failed
  (a status code, or `network`); the sync backs off (not for a 4xx such as 403: backing off would not help).
- `google-chat sync: a conversation answered 403; skipped`: you left it, or its permissions changed; the others go on.
- `google-chat: a reaction could not be saved (…)`, `… a message's reactions could not be read (…)`,
  `… a thread could not be read (…)`, `… a picture could not be fetched (…)`: Google or the network failed (*tooBig*: over
  10 MB); everything else goes on.
- `google-chat: the muted Spaces could not be saved (…)`: `data/` cannot be written; they hold until the mod restarts.
- `google-chat: sending failed (…)`: the reply did not go out; its text comes back to the composer (also when no
  answer comes within 20 seconds: *timeout*).
