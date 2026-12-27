# Encyclopedia 2000 Privacy Policy

**Effective November 28, 2026**

Encyclopedia 2000 is a free desktop encyclopedia for Windows, Mac, and Linux. It's built to respect your privacy: it has no accounts, no ads, no analytics, and no tracking, and it doesn't collect or sell any personal information.

## What stays on your computer

The app saves a few things so it works the way you left it. They're stored only on your computer and are never sent anywhere:

- Your settings from Tools → Options, such as sound, text size, Wikipedia language, and startup choices
- Your favorites and their folders, and the activities you've starred
- Your history: the articles you've read and when (Recently viewed is its newest few)
- Articles you download for offline reading, with their pictures and sounds (and videos, if you choose them)
- Game progress, such as Star Chart stars and score and Passport's stamps
- What you enter in activities, such as the birthday in The Day You Were Born and the people in Lifelines
- The window's size and position
- Your offline library, if you download one: a Wikipedia file saved in the folder you choose in **Tools → Offline Library**, along with the library's settings (Online or Offline mode, "use the offline library first", and the image choice) and the progress of a download in progress
- A log of problems reading your offline library (library-errors.log), if there are any: what the app was doing (such as the words you searched for), the error, and the library file's name and size, for you to send in if you choose. It's kept short (the newest entries), and you can delete it any time.

The installed version keeps these in your user profile on your computer. The portable version keeps them in an "Encyclopedia 2000 Data" folder next to the program.

To remove an offline library, use **Remove…** in **Tools → Offline Library** (or delete its file from the folder shown there). To remove downloaded articles, use **Remove…** in **Tools → Options → Storage**, or delete them in **My Articles**. To clear your history, use **Clear History…** on the History page (in **My Articles**) or in **Tools → Options → Privacy**; **Pause history** on the History page stops adding to it. To remove the rest, uninstall the app, or (for the portable version) delete the "Encyclopedia 2000 Data" folder. Uninstalling may leave your settings folder behind; you can delete it from `%APPDATA%\encyclopedia-2000`.

## What the app connects to

To show you articles and keep itself up to date, the app connects to these services. Like any website you visit, they can see your computer's IP address and the request being made (for example, which article you opened). The app identifies itself to them as Encyclopedia 2000, with its version number, website, and the app's own contact address (hello@encyclopedia2000.com), as Wikimedia asks apps to do. It doesn't send your name, email, or any other personal information.

| Service | Why |
| --- | --- |
| **Wikipedia** (en.wikipedia.org, or the site for the language you choose: es, fr, de, it, or pt.wikipedia.org) | Articles, search, featured content, "On this day" events, and which languages an article is available in |
| **Wikimedia Commons** (upload.wikimedia.org and commons.wikimedia.org) | Pictures, videos, and sounds, and the Media of the Day and Featured Sounds lists |
| **Wikimedia** (wikimedia.org) | Pictures of math formulas in articles |
| **Wikidata** (query.wikidata.org) | Facts in World Explorer and Lifelines |
| **GitHub** (github.com) | Checking for and downloading updates (Windows, Mac, and Linux copies that don't update through the system) |
| **encyclopedia2000.com** | News and notices about the app (a small file, notice.json), at most once a day. The site is hosted on GitHub Pages and served through Cloudflare, which process your IP address to deliver it, as any web host does |
| **apt.encyclopedia2000.com** | Linux, if you installed the .deb: your computer's own update check (Update Manager, Software Updater, or `apt update`) reads the list of versions here and downloads new ones, like any other software source. The app itself doesn't contact it. It's stored on Cloudflare R2, which processes your IP address to deliver it, as any web host does |
| **flatpak.encyclopedia2000.com** | Linux, if you installed the Flatpak: Flatpak (or your software center) reads the list of versions here and downloads new ones, with your other apps' updates. The app itself doesn't contact it. It's stored on Cloudflare R2, which processes your IP address to deliver it, as any web host does |
| **Flathub** (dl.flathub.org) | Only when installing or updating the Flatpak: Flatpak downloads the shared parts Electron apps use (the runtime) from Flathub, if they aren't already on your computer. Flathub's privacy policy applies |
| **Kiwix** (opds.library.kiwix.org and download.kiwix.org) | Only if you use the offline library: the list of library files, their sizes, and new editions (when you open **Tools → Offline Library**, at most once a day for each language you look at, and otherwise at most once a month once you have a library), and the address of each download |
| **Download mirrors** (listed by Kiwix, for example dumps.wikimedia.org and your.org) | Only while you download an offline library: the file itself, from mirror servers run by universities, companies, and volunteers. The app uses them in the order Kiwix lists |

These services are covered by their own privacy policies: the [Wikimedia Foundation Privacy Policy](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy) for Wikipedia, Wikimedia Commons, and Wikidata, the [GitHub Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) for GitHub, and Kiwix's and each mirror operator's own policies for library downloads.

When you read an article from your offline library while you're connected, the app may load sharper copies of its pictures from Wikipedia (unless you choose **Use the library's images only** in **Tools → Offline Library**).

You can turn off automatic update checks in **Tools → Options → Privacy**. The portable version asks on its first start whether to check for updates (and news), and whether to also update automatically; it contacts nothing until you answer, and **Don't Check** turns news off too. Otherwise it downloads an update only when you choose **Download**, and switches to it only when you choose **Restart Now** or **Update on Close**.

On Linux, a copy installed from the .deb (from 0.6.1) updates through your computer's own updates, from apt.encyclopedia2000.com, and doesn't check for updates itself. To stop that, delete `/etc/apt/sources.list.d/encyclopedia-2000.sources`; the app then checks GitHub itself, as above. The Flatpak also updates through your computer (from flatpak.encyclopedia2000.com) and never checks for updates itself; to stop its updates, run `flatpak mask com.encyclopedia2000.Encyclopedia2000` (`flatpak mask --remove …` undoes it).

You can turn off news on the Home page in **Tools → Options → Privacy**. Notices about problems that need your attention come with the update check. With both turned off, the app doesn't check for news or notices at all.

## Offline mode

In **Offline mode** (chosen from the connection light in the status bar), the app's window loads nothing from the internet: articles, search, pictures, and everything else come only from your offline library, and automatic update checks and news checks are skipped. A library download you start yourself, or one already in progress, still runs. Links you choose to open in your web browser still open there.

## Links that open in your web browser

Some buttons open web pages in your own browser instead of inside the app, such as **View on Wikipedia**, **Donate**, and **Send Feedback**. Once you're on those sites, their own privacy policies apply. In particular:

- **Send Feedback** offers our **Discord server** and a **Google Form**. The form is anonymous unless you choose to enter an email address for a reply. It fills in your app version and operating system version for you; nothing is sent until you press Submit. Google's and Discord's privacy policies apply to what you share there.
- **Donate** offers Wikipedia's donation page (run by the Wikimedia Foundation) and a tip page for the developer on **Ko-fi**. The app doesn't know whether you donate, and nothing about you is sent. The Wikimedia Foundation's and Ko-fi's privacy policies apply to any donation.

## This website

encyclopedia2000.com uses no cookies and no advertising or cross-site trackers, and its fonts are served from the site itself. It uses **Cloudflare Web Analytics** to count visits: which pages are viewed, which site you came from, and your general country and type of device. It doesn't use cookies, doesn't follow you across other sites, and doesn't collect personal information. The site is hosted on GitHub Pages and served through Cloudflare, which, like any web host, process your IP address to deliver the pages and protect the site. Download links lead to GitHub. These analytics apply only to the website; the Encyclopedia 2000 app itself has none.

## Email sign-ups

You can give us your email address in two places: on our beta sign-up page, to get the download link, and on our home page, to get news. We use **Kit** (kit.com), an email service, for both. Kit stores your email address, the date you signed up, and whether you asked for news. We use your address only to send what you asked for: the download link, news, or both. We never sell or share it, and the app itself never sees it.

If you only asked for the download link, we delete your address within 90 days. If you asked for news, we keep it until you unsubscribe with the link at the bottom of every email, and delete it within 90 days after that. Kit's [privacy policy](https://kit.com/privacy) also applies. Sign-up is for people 13 and older.

## Children

The Encyclopedia 2000 app doesn't collect personal information from anyone, including children. Email sign-ups are for people 13 and older.

## Changes

If this policy changes, the new version will be posted here with a new effective date, and noted in the release notes.

## Contact

Questions about privacy? Email [hello@encyclopedia2000.com](mailto:hello@encyclopedia2000.com), ask on our [Discord](https://discord.encyclopedia2000.com), or use the [feedback form](https://docs.google.com/forms/d/e/1FAIpQLSfCzlaWDSgLJfiaTmDzbbJ9dW2yQLKUjwxtbEqByurrhiARYg/viewform).
