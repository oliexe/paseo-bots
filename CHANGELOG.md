# Changelog

Release Please writes this file from conventional commit messages (`feat:`, `fix:`, `perf:`, `docs:`).

## [0.16.1](https://github.com/oliexe/paseo-bots/compare/v0.16.0...v0.16.1) (2027-01-02)


### Bug fixes

* create background-workspace bot chats as background agents ([#154](https://github.com/oliexe/paseo-bots/issues/154)) ([5264640](https://github.com/oliexe/paseo-bots/commit/5264640cf2e0a6a648d4d1dd1b65308722cc9d0a))

## [0.16.0](https://github.com/oliexe/paseo-bots/compare/v0.15.2...v0.16.0) (2027-01-01)


### Features

* add toggleable multi-bot overview dashboard ([#141](https://github.com/oliexe/paseo-bots/issues/141)) ([2c0c434](https://github.com/oliexe/paseo-bots/commit/2c0c4342f12140f7c9add6ef397917583a95b12c))
* **composer:** follow Paseo's Send shortcut setting ([#149](https://github.com/oliexe/paseo-bots/issues/149)) ([498f819](https://github.com/oliexe/paseo-bots/commit/498f819c3d5d6789c8eba02642876cb4fbb5af09))
* expose same-host RPCs to list bots and create idle chats ([#146](https://github.com/oliexe/paseo-bots/issues/146)) ([c44f3cb](https://github.com/oliexe/paseo-bots/commit/c44f3cb6a353f8a75ac3e57911dd9c694b564368))


### Bug fixes

* **deps:** override ws to 8.23.4 to clear two high DoS advisories ([#150](https://github.com/oliexe/paseo-bots/issues/150)) ([ee52af2](https://github.com/oliexe/paseo-bots/commit/ee52af2b37bf010522c2d3f7eb55063998c5fc0f))

## [0.15.2](https://github.com/oliexe/paseo-bots/compare/v0.15.1...v0.15.2) (2026-12-30)


### Bug fixes

* connect to the daemon's owner socket so a config.json password works ([#143](https://github.com/oliexe/paseo-bots/issues/143)) ([fca333b](https://github.com/oliexe/paseo-bots/commit/fca333baa5fecba8ddb15226cd8455836651fc10)), closes [#142](https://github.com/oliexe/paseo-bots/issues/142)

## [0.15.1](https://github.com/oliexe/paseo-bots/compare/v0.15.0...v0.15.1) (2026-12-29)


### Bug fixes

* **deps:** refresh shipped shrinkwrap to clear audit advisories ([#139](https://github.com/oliexe/paseo-bots/issues/139)) ([ecef2a7](https://github.com/oliexe/paseo-bots/commit/ecef2a7adfc2538ab1ab5f820ba93ec64c5614af))

## [0.15.0](https://github.com/oliexe/paseo-bots/compare/v0.14.0...v0.15.0) (2026-12-27)


### Features

* add a keyboard shortcut to open the latest bot chat ([#138](https://github.com/oliexe/paseo-bots/issues/138)) ([0992c7b](https://github.com/oliexe/paseo-bots/commit/0992c7bcf40a6ad34130411eceeba2f6607999db)), closes [#123](https://github.com/oliexe/paseo-bots/issues/123)


### Bug fixes

* avoid shadowing provider /learn in non-Bot chats ([#136](https://github.com/oliexe/paseo-bots/issues/136)) ([305922f](https://github.com/oliexe/paseo-bots/commit/305922f4c001659714340334d2760da5bd2a8562))

## [0.14.0](https://github.com/oliexe/paseo-bots/compare/v0.13.0...v0.14.0) (2026-12-26)


### Features

* give new bots readable ids ([#133](https://github.com/oliexe/paseo-bots/issues/133)) ([ff1398a](https://github.com/oliexe/paseo-bots/commit/ff1398a844e1a78ea28c55ed570f7e9cbb679769)), closes [#131](https://github.com/oliexe/paseo-bots/issues/131)
* let bots propose sending routine results to the current chat ([#130](https://github.com/oliexe/paseo-bots/issues/130)) ([54a7e70](https://github.com/oliexe/paseo-bots/commit/54a7e70ad9225e113167eb50c63c11eb6179d51d))

## [0.13.0](https://github.com/oliexe/paseo-bots/compare/v0.12.0...v0.13.0) (2026-12-25)


### Features

* keep detached delegated agents in the chat's subagents bar ([#129](https://github.com/oliexe/paseo-bots/issues/129)) ([c149aed](https://github.com/oliexe/paseo-bots/commit/c149aed5211a86d59e1a2954c7966eb5186abb41)), closes [#126](https://github.com/oliexe/paseo-bots/issues/126)


### Bug fixes

* use Paseo's durable plugin API for background work ([#127](https://github.com/oliexe/paseo-bots/issues/127)) ([1670fb5](https://github.com/oliexe/paseo-bots/commit/1670fb52dff5660123e6db4611c94244949a1354)), closes [#125](https://github.com/oliexe/paseo-bots/issues/125)

## [0.12.0](https://github.com/oliexe/paseo-bots/compare/v0.11.0...v0.12.0) (2026-12-24)


### Features

* add Spanish (es) UI localization ([#121](https://github.com/oliexe/paseo-bots/issues/121)) ([4557030](https://github.com/oliexe/paseo-bots/commit/4557030c132c19c32ef79ef2487a16bfd061d0ee))
* let a routine keep its runs in the same chat ([#122](https://github.com/oliexe/paseo-bots/issues/122)) ([8175ad2](https://github.com/oliexe/paseo-bots/commit/8175ad26802eb7f93a4ab4d0583bee545febeb8d))


### Bug fixes

* **chat:** keep a bot's workspace across /clear and renames ([#119](https://github.com/oliexe/paseo-bots/issues/119)) ([85fd48d](https://github.com/oliexe/paseo-bots/commit/85fd48d3749a7cd2cae7605992a93428507598d6))
* **chat:** open mobile bot chats at the bottom ([#116](https://github.com/oliexe/paseo-bots/issues/116)) ([b23b581](https://github.com/oliexe/paseo-bots/commit/b23b581dc0870ff523c47889daa5f806f2558117))
* **composer:** keep queue failure pause across remounts to prevent duplicate sends ([#117](https://github.com/oliexe/paseo-bots/issues/117)) ([1c827db](https://github.com/oliexe/paseo-bots/commit/1c827dbe749e11c01d626e423e6c23c39d328ac7))
* fail a routine run that waits too long for an approval ([#118](https://github.com/oliexe/paseo-bots/issues/118)) ([2a0aae6](https://github.com/oliexe/paseo-bots/commit/2a0aae6fef8fd1338b711b05ef25d215f9f75cf4))

## [0.11.0](https://github.com/oliexe/paseo-bots/compare/v0.10.0...v0.11.0) (2026-12-23)


### Features

* add Up/Down prompt history recall to the composer ([#105](https://github.com/oliexe/paseo-bots/issues/105)) ([ebb5ab0](https://github.com/oliexe/paseo-bots/commit/ebb5ab0b8ec4f23a1fb960f56afc2bde6682228c))
* save provider options like Fast mode on each bot ([0631de5](https://github.com/oliexe/paseo-bots/commit/0631de5d6d33c7e7ee42dc6f1221634135517c2b)), closes [#112](https://github.com/oliexe/paseo-bots/issues/112)


### Bug fixes

* **chat:** open file links outside the bot's workspace ([b45b79b](https://github.com/oliexe/paseo-bots/commit/b45b79bcdfe53abfb5da365529247159ef75a182)), closes [#111](https://github.com/oliexe/paseo-bots/issues/111)
* **chat:** open long chats at their recent window after switching back ([9ffa53f](https://github.com/oliexe/paseo-bots/commit/9ffa53f2f5e7a388bcf3653fee9bf23d3fb1aed1)), closes [#110](https://github.com/oliexe/paseo-bots/issues/110)
* expand compactProviderSnapshot payloads from Paseo 0.22+ ([#109](https://github.com/oliexe/paseo-bots/issues/109)) ([1c885e1](https://github.com/oliexe/paseo-bots/commit/1c885e1e3a849a518714898484db029db11b3cb6))


### Performance

* **chats:** parallelize workspace chat queries and scope unlabeled invalidation ([#108](https://github.com/oliexe/paseo-bots/issues/108)) ([96c6161](https://github.com/oliexe/paseo-bots/commit/96c616126880db6ce1748752e340bb464e5e4e78))

## [0.10.0](https://github.com/oliexe/paseo-bots/compare/v0.9.0...v0.10.0) (2026-12-21)


### Features

* show outgoing user messages optimistically and sync immediately ([#103](https://github.com/oliexe/paseo-bots/issues/103)) ([74d7286](https://github.com/oliexe/paseo-bots/commit/74d7286fd70801de811e5df8913b4dbfcb22ceb5))


### Bug fixes

* **chat:** isolate pending sends by host and reconcile each echo once ([3ffe9a0](https://github.com/oliexe/paseo-bots/commit/3ffe9a0191c5191b9fb81d8c803a31cffb543d4f))
* **chat:** report chat seen on window focus and composer activity ([#100](https://github.com/oliexe/paseo-bots/issues/100)) ([b0b0c0d](https://github.com/oliexe/paseo-bots/commit/b0b0c0d033cb4f52c7bfc4e16aa243580a9d36d4))
* keep streaming chats mounted on focus loss and avoid reveal reset ([#102](https://github.com/oliexe/paseo-bots/issues/102)) ([9e15d25](https://github.com/oliexe/paseo-bots/commit/9e15d25a334411049b8494e492cb346053a3ecb2))
* switch to the bot's team when opening it from Paseo's sidebar ([#101](https://github.com/oliexe/paseo-bots/issues/101)) ([e7875aa](https://github.com/oliexe/paseo-bots/commit/e7875aafebce537d7a54661c8714f31b8d7ff3e5))

## [0.9.0](https://github.com/oliexe/paseo-bots/compare/v0.8.0...v0.9.0) (2026-12-20)


### Features

* add in-picker profile editor, provider option controls, and per-bot selection memory ([e1fdbb6](https://github.com/oliexe/paseo-bots/commit/e1fdbb6be9f2d5d09f43a0583c5a23a05a39aa0c))
* add Paseo-style profile/provider model picker, provider switching, and Shift+Tab mode shortcut ([252fc04](https://github.com/oliexe/paseo-bots/commit/252fc04ef1d423af6df6650d63f0807b628733a7))
* allow bot chats to start without a first turn ([2162a02](https://github.com/oliexe/paseo-bots/commit/2162a022e19e1b3caa7c27f870e3775c73347440))
* archive the current chat from its header menu ([20f946b](https://github.com/oliexe/paseo-bots/commit/20f946b4b41fd3acb009754750fcd39a34598879)), closes [#89](https://github.com/oliexe/paseo-bots/issues/89)
* collapse sidebar to 56pt mini rail with chevron toggle and touch resize ([2a362b6](https://github.com/oliexe/paseo-bots/commit/2a362b6099e1facd7501f5df5a2d02fbc196e874))
* let mobile drafts open Paseo attachments before the first message ([48f7658](https://github.com/oliexe/paseo-bots/commit/48f765807c312e83ddaaaa612f733438648cf3b8))
* open Paseo attachments inside bot chats and avoid double keyboard padding ([88f2d78](https://github.com/oliexe/paseo-bots/commit/88f2d78cebc6745ae726a77cb7db4da5b0678b3b))
* search cached chat titles and pins in the sidebar ([882661c](https://github.com/oliexe/paseo-bots/commit/882661ca4e9e829a3819b4fb7959a484903ac5ef)), closes [#90](https://github.com/oliexe/paseo-bots/issues/90)
* support drag-and-drop bot reordering in sidebar ([2c99689](https://github.com/oliexe/paseo-bots/commit/2c996892502c33e8c83a27a043eb9858f9264e20))


### Bug fixes

* address self-review issues in profile editor, option persistence, and live profile apply ([0c74086](https://github.com/oliexe/paseo-bots/commit/0c740867c89625bbc02d292fe86b054832578804))
* avoid duplicating transferred draft text when keeping attachments ([cd01e3b](https://github.com/oliexe/paseo-bots/commit/cd01e3bd6b1c34c72f558a22f773c7d97d418b01))
* **chat:** keep mobile inputs visible above the Android keyboard ([f1c2df3](https://github.com/oliexe/paseo-bots/commit/f1c2df34f5e6fd66bc153de0e2a9768235e44b3a))
* **chat:** use a forward Android list to keep card inputs in view ([1bb76d3](https://github.com/oliexe/paseo-bots/commit/1bb76d3797f9edd357c49a22f21ceabb15af470f))
* queue rapid Shift+Tab mode cycles without losing focus and skip unattended modes mid-turn ([99c796e](https://github.com/oliexe/paseo-bots/commit/99c796efe7d71c8c14cd13eaf3644ce9262d4f7b))
* **rail:** use map() for chat popover entries to avoid Hermes loop closure bug ([02187c9](https://github.com/oliexe/paseo-bots/commit/02187c9a8e431aa1e9df3563abf7b101003addb4))
* refine resize handle layering, rail identity, and drag previews ([76a3057](https://github.com/oliexe/paseo-bots/commit/76a30575657828c747976c82a7932f7a5af8b110))
* restore native sidebar scroll position across chat routes ([33def3b](https://github.com/oliexe/paseo-bots/commit/33def3ba8afa387dfbd05e086fba28855eac3474))
* surface refresh errors, track keyboard scroll, and drop unreachable closed hint ([415e7f5](https://github.com/oliexe/paseo-bots/commit/415e7f50082f7d070d54e9007f0261df6fa61c73))
* unstick native sidebar restore on sub-pixel and shortened lists ([e015367](https://github.com/oliexe/paseo-bots/commit/e0153672666a60346e4ff17729be19097055ed15))


### Performance

* hibernate hidden screens, patch chat cache in-memory, and optimize chat streaming ([6857259](https://github.com/oliexe/paseo-bots/commit/6857259e8a57cd149ebcfd19beeba867c99545e2))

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
