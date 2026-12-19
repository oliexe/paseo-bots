# Changelog

Release Please writes this file from conventional commit messages (`feat:`, `fix:`, `perf:`, `docs:`).

## [0.8.0](https://github.com/oliexe/paseo-bots/compare/v0.7.0...v0.8.0) (2026-12-19)


### Features

* add desktop left sidebar collapse toggle ([#82](https://github.com/oliexe/paseo-bots/issues/82)) ([a0fd7a9](https://github.com/oliexe/paseo-bots/commit/a0fd7a9695444df0d41ed58b32bcd3ba5791580e))
* add Korean (ko) UI localization ([#84](https://github.com/oliexe/paseo-bots/issues/84)) ([702e58b](https://github.com/oliexe/paseo-bots/commit/702e58bb5c6bbf5d9bfb001fde6fb53cb0dde28e))
* optionally archive successful routine chats after posting results ([404cc14](https://github.com/oliexe/paseo-bots/commit/404cc14a3c8e5125eb86f073d56d160faed0726a))


### Bug fixes

* confirm bot archives and distinguish the chat archive action ([404cc14](https://github.com/oliexe/paseo-bots/commit/404cc14a3c8e5125eb86f073d56d160faed0726a))
* scope custom chat link interception and open workspace paths and folders ([#80](https://github.com/oliexe/paseo-bots/issues/80)) ([df98720](https://github.com/oliexe/paseo-bots/commit/df98720147c4e85e4e944bbb949a2dbd7d360129))
* wrap long answer card questions and reject foreign absolute workspace paths ([404cc14](https://github.com/oliexe/paseo-bots/commit/404cc14a3c8e5125eb86f073d56d160faed0726a))

## [0.7.0](https://github.com/oliexe/paseo-bots/compare/v0.6.2...v0.7.0) (2026-12-18)


### Features

* add Agent steps detail level (Simple, Standard, Detailed) to bot chats ([#57](https://github.com/oliexe/paseo-bots/issues/57)) ([8fa45bb](https://github.com/oliexe/paseo-bots/commit/8fa45bb0edf5678bc1b3219df33a1e8aabb7045a))
* add Paseo-style model, thinking and mode controls to bot composer ([#56](https://github.com/oliexe/paseo-bots/issues/56)) ([4a822a9](https://github.com/oliexe/paseo-bots/commit/4a822a93047fafa64085904a2704e350f10c1e8e))
* archive chats optimistically ([#77](https://github.com/oliexe/paseo-bots/issues/77)) ([7ab52de](https://github.com/oliexe/paseo-bots/commit/7ab52de02c647bcfee5e33cdd9fad2f7cee6fb71))
* fork bot chats, use Paseo’s chat view and attach photos via Paseo on mobile ([2bf5963](https://github.com/oliexe/paseo-bots/commit/2bf5963082e6936d8d692acbcb10e152ba846430)), closes [#41](https://github.com/oliexe/paseo-bots/issues/41) [#44](https://github.com/oliexe/paseo-bots/issues/44) [#65](https://github.com/oliexe/paseo-bots/issues/65) [#75](https://github.com/oliexe/paseo-bots/issues/75)
* open pinned bots in Paseo chat ([#76](https://github.com/oliexe/paseo-bots/issues/76)) ([cc91b35](https://github.com/oliexe/paseo-bots/commit/cc91b356b9e81b6cdea805d43dbb2a6dea3d8db4))
* open workspace file links in Paseo ([#58](https://github.com/oliexe/paseo-bots/issues/58)) ([7d78cd7](https://github.com/oliexe/paseo-bots/commit/7d78cd7fbe169f5ecaf8b63a306d97114b219724))
* report delegated agent outcomes to bot chats ([#72](https://github.com/oliexe/paseo-bots/issues/72)) ([7d0e69e](https://github.com/oliexe/paseo-bots/commit/7d0e69eefe69fa7d7a239a75174c30f1cf6b5577))
* show delegated subagents track in bot chats ([#71](https://github.com/oliexe/paseo-bots/issues/71)) ([82d4645](https://github.com/oliexe/paseo-bots/commit/82d464541d952a8efe582fff22d49e20dcb2bc4c))
* show waiting status for chats awaiting delegated work ([#70](https://github.com/oliexe/paseo-bots/issues/70)) ([bf85b01](https://github.com/oliexe/paseo-bots/commit/bf85b01ac2d007c31ef6a4cf4edfb62541093bbe))
* support drag-and-drop chat reordering in manual sort mode ([#62](https://github.com/oliexe/paseo-bots/issues/62)) ([0abe435](https://github.com/oliexe/paseo-bots/commit/0abe435631730ea7bce4ec0f4df19f3546f9e7e9))
* warn when an open chat no longer matches its bot's settings ([#68](https://github.com/oliexe/paseo-bots/issues/68)) ([aa80650](https://github.com/oliexe/paseo-bots/commit/aa80650b99968d6ceb1b5ccf52b970d7f443c100)), closes [#54](https://github.com/oliexe/paseo-bots/issues/54)


### Bug fixes

* check report senders strictly and clear markers on every page ([27176bd](https://github.com/oliexe/paseo-bots/commit/27176bdb842de91eb3098c447e2a38a7ee582bdb))
* read worktree markers only and retry unverifiable report targets ([575966d](https://github.com/oliexe/paseo-bots/commit/575966daa000bbe7c1715c37312537abf1b4f219))
* scope delegated agent reports to marked worktrees and live bot chats ([e2d5c19](https://github.com/oliexe/paseo-bots/commit/e2d5c19161c408e996a14973a84b32f81155aacc))
* start the paseo, claude and codex CLIs on Windows ([#74](https://github.com/oliexe/paseo-bots/issues/74)) ([19f9c2f](https://github.com/oliexe/paseo-bots/commit/19f9c2f063dc5a59cb5495eda982330087ada07c)), closes [#73](https://github.com/oliexe/paseo-bots/issues/73)


### Documentation

* describe worktree-only markers and who can set them ([7da4588](https://github.com/oliexe/paseo-bots/commit/7da45881b7ad165a955a7445ef348f43e67f3a62))
* document delegated agent reports in README ([4bb0509](https://github.com/oliexe/paseo-bots/commit/4bb0509ea3e8ffd09a7174e4710be3599eac71d0))
* match delegated agent report notes to the marker checks ([3c374c3](https://github.com/oliexe/paseo-bots/commit/3c374c367d41e38ae81960110e57eb4252f10e67))
* say a main checkout's workspace marker is never used ([467dc37](https://github.com/oliexe/paseo-bots/commit/467dc37c8490aed099e2fe1df41a6cd0398fa2c9))

## [0.6.2](https://github.com/oliexe/paseo-bots/compare/v0.6.1...v0.6.2) (2026-12-16)


### Bug fixes

* make provider, model and other long selects scrollable on desktop and mobile ([#64](https://github.com/oliexe/paseo-bots/issues/64)) ([b7bf6a3](https://github.com/oliexe/paseo-bots/commit/b7bf6a37a05adbdfacb845de9ebc34da5829ca6f))
* prevent sidebar blank flash when switching bot chats ([#63](https://github.com/oliexe/paseo-bots/issues/63)) ([0262f86](https://github.com/oliexe/paseo-bots/commit/0262f862820e7a51a3ce481f8949e73599bb2ecf))

## [0.6.1](https://github.com/oliexe/paseo-bots/compare/v0.6.0...v0.6.1) (2026-12-16)


### Bug fixes

* autocomplete inline skill slash commands in the bot composer ([#53](https://github.com/oliexe/paseo-bots/issues/53)) ([bd9ebb8](https://github.com/oliexe/paseo-bots/commit/bd9ebb8870b790a4cb970be362481c0704d7915f))
* name the model "Default" resolves to and flag providers without one ([#60](https://github.com/oliexe/paseo-bots/issues/60)) ([6a8c796](https://github.com/oliexe/paseo-bots/commit/6a8c7962f03058022e3fee29008d943669cd6643)), closes [#55](https://github.com/oliexe/paseo-bots/issues/55)
* open web bot chats directly at the bottom without top-to-bottom scroll flash ([#59](https://github.com/oliexe/paseo-bots/issues/59)) ([306da8a](https://github.com/oliexe/paseo-bots/commit/306da8ad16b633d4f6755006b77e03a513c34b2e))

## [0.6.0](https://github.com/oliexe/paseo-bots/compare/v0.5.2...v0.6.0) (2026-12-15)


### Features

* auto-rename bot chats with a light model or local CLI ([#43](https://github.com/oliexe/paseo-bots/issues/43)) ([85099f8](https://github.com/oliexe/paseo-bots/commit/85099f8afabe1514edb5174a29bd2478703e12d5))
* support Paseo client slash commands in bot composer ([#42](https://github.com/oliexe/paseo-bots/issues/42)) ([43cda24](https://github.com/oliexe/paseo-bots/commit/43cda2499be717d20f0384af4dffad485f6f464c))


### Bug fixes

* allow auto-summarize for unlabeled bot workspace chats ([#50](https://github.com/oliexe/paseo-bots/issues/50)) ([31de4f7](https://github.com/oliexe/paseo-bots/commit/31de4f780039a6a6ea952c9a2d8ea74c8b7112a5))
* make bot handoff notifications one-shot and suppress inline duplicates ([#49](https://github.com/oliexe/paseo-bots/issues/49)) ([210bc29](https://github.com/oliexe/paseo-bots/commit/210bc29d642049451c9c60c82ff48d117969fd3e))
* pass PASEO_PASSWORD to the plugin's own daemon connections ([#51](https://github.com/oliexe/paseo-bots/issues/51)) ([c7984d3](https://github.com/oliexe/paseo-bots/commit/c7984d3abbd60ab50d6322ede55bf63b14579c03)), closes [#48](https://github.com/oliexe/paseo-bots/issues/48)

## [0.5.2](https://github.com/oliexe/paseo-bots/compare/v0.5.1...v0.5.2) (2026-12-15)


### Bug fixes

* include unlabeled chats created in a bot's workspace ([#39](https://github.com/oliexe/paseo-bots/issues/39)) ([bc0ce1e](https://github.com/oliexe/paseo-bots/commit/bc0ce1e6ffd629dcf9b67c0868337b170cf1241e))
* prevent blank or missing chat text on web and rapid streams ([#40](https://github.com/oliexe/paseo-bots/issues/40)) ([7649c15](https://github.com/oliexe/paseo-bots/commit/7649c1544d67ba503bb612c2c943e663cb30e54a))
* show other plugins' timeline cards in bot chats instead of dropping them ([#46](https://github.com/oliexe/paseo-bots/issues/46)) ([fe1b2c1](https://github.com/oliexe/paseo-bots/commit/fe1b2c13a921d6f8098296f2c3a82a09a5a885fa)), closes [#38](https://github.com/oliexe/paseo-bots/issues/38)

## [0.5.1](https://github.com/oliexe/paseo-bots/compare/v0.5.0...v0.5.1) (2026-12-15)


### Bug fixes

* keep bot chats live when the host stops sending timeline events ([#36](https://github.com/oliexe/paseo-bots/issues/36)) ([549a435](https://github.com/oliexe/paseo-bots/commit/549a435af3696ae9207c934214c9a1722cc8a1c2)), closes [#35](https://github.com/oliexe/paseo-bots/issues/35)

## [0.5.0](https://github.com/oliexe/paseo-bots/compare/v0.4.1...v0.5.0) (2026-12-13)


### Features

* bigger, more vivid blobs, and listing images that star them ([8d27d39](https://github.com/oliexe/paseo-bots/commit/8d27d3955993622309ec2a2c0849698df2bf955f))
* blob avatars, the default picture for new bots ([5cd79fb](https://github.com/oliexe/paseo-bots/commit/5cd79fbec862b227d8ec3449abe09a43bb643a8c))
* five more avatar styles in the blob family ([663c71e](https://github.com/oliexe/paseo-bots/commit/663c71e4b170696a76b6f0d331ad1cc49819c72d))
* phone, foldable and tablet layouts follow Paseo's own structure ([80f2765](https://github.com/oliexe/paseo-bots/commit/80f27659f5167aaeecc65c30a42e08c2e322e776))


### Documentation

* hero listing image with a floating swarm of bots ([ed8b455](https://github.com/oliexe/paseo-bots/commit/ed8b4555b1655386a9a55f4f3bcafaa54510fc64))
* listing images carry Paseo's butterfly mark with "Bots" ([db58790](https://github.com/oliexe/paseo-bots/commit/db587908e94784da4ce9bec7661e8fb73ce116b2))
* Paseo mark with "Bots" above the hero headline ([321cbf8](https://github.com/oliexe/paseo-bots/commit/321cbf8e6c302f9f18f700867b4472d32b536ad3))
* shorter README usage, one short section per feature ([c448e01](https://github.com/oliexe/paseo-bots/commit/c448e012bf5211b747e4511e7d45d6446e9ed2f5))
* zh-CN overview, overview wording, npm description matches manifest ([7121764](https://github.com/oliexe/paseo-bots/commit/712176454789e5f4c027ea658fa0e914f377f897))

## [0.4.1](https://github.com/oliexe/paseo-bots/compare/v0.4.0...v0.4.1) (2026-12-13)

### Features

* plugin icon uses the sidebar's Bot glyph on slate ([fb86562](https://github.com/oliexe/paseo-bots/commit/fb86562))
* listing icon and promo images for the plugin page ([1217e50](https://github.com/oliexe/paseo-bots/commit/1217e50))
* connected apps listing frame from the Composio catalog ([c2f7297](https://github.com/oliexe/paseo-bots/commit/c2f7297))

## [0.4.0](https://github.com/oliexe/paseo-bots/compare/v0.3.1...v0.4.0) (2026-12-13)

### Features

* Simplified Chinese UI, e2e walkthrough, docs for the new features ([526b02d](https://github.com/oliexe/paseo-bots/commit/526b02d))
* follow Paseo's app language, with Simplified Chinese for navigation ([ac179a0](https://github.com/oliexe/paseo-bots/commit/ac179a0))
* rename chats, clear their dot, notify, visible chats, sidebar pins ([e624545](https://github.com/oliexe/paseo-bots/commit/e624545))
* let a bot opt out of the memory section ([af414c5](https://github.com/oliexe/paseo-bots/commit/af414c5))

### Bug fixes

* apply a proposal that deletes a bot when there are no bookmarks ([5e63680](https://github.com/oliexe/paseo-bots/commit/5e63680))
* polish chat settings, kebab scrim on selected rows, log reply notifications ([1dc24ea](https://github.com/oliexe/paseo-bots/commit/1dc24ea))
* show a chat's history at once when switching back to it ([bdfa879](https://github.com/oliexe/paseo-bots/commit/bdfa879))
* render `ui` and `app` cards in bot chats ([c0e168e](https://github.com/oliexe/paseo-bots/commit/c0e168e))
* don't call MEMORY.md loaded while memory is off ([7d855bd](https://github.com/oliexe/paseo-bots/commit/7d855bd))
* recognise OMP's bridged MCP tool names ([8107fe3](https://github.com/oliexe/paseo-bots/commit/8107fe3))
* distinguish chat activity from viewing metadata ([90a9cd2](https://github.com/oliexe/paseo-bots/commit/90a9cd2))
* preserve sidebar position across chat navigation ([f20836b](https://github.com/oliexe/paseo-bots/commit/f20836b))
