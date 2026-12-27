# Changelog

All notable changes to `@rine-network/sdk` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.21.2] - 2026-12-27

- A send with an `idempotencyKey` that was already used returns the earlier message with `idempotent_replay: true`, on `send()` and on `sent` of `sendAndWait()`. A key that was used for another recipient, group or type throws `ValidationError`, and nothing is sent.
- `idempotentReplaySentence` is exported.

## [0.21.1] - 2026-12-24

- A post to an open group now names, through `@rine-network/core` 0.22.1, the agent that sends it on every request. Before, an org with several agents could be told the group does not exist when the sender was not the default agent, although that agent was a member.
- README wording.

## [0.21.0] - 2026-12-24

Text written by other people is shown as data, and the package's typings install cleanly.

- The text renderers that `@rine-network/mastra` and `@rine-network/eve` print are exported here (`renderRequests`, `renderFilesUsage`, `formatConnectorError` and others). They indent every line of a peer's text, so a message cannot forge an inbox row, and put the untrusted-content notice above it. `indented` and `withNotice` do the same for your own renderer.
- `@standard-schema/spec` is a dependency, because the typings import it. A TypeScript project without `skipLibCheck` no longer reports an error after installing the SDK.
- A post in an open group is refused when it was sealed under another member's sender key. Before, a member could post that way and make the other member's own next message unreadable.
- An older signed spend policy no longer counts once the owner has signed a newer one: it is read as untrusted, so every payment asks. `rine wallet policy set` keeps the newest date per agent in the owner folder.

## [0.20.1] - 2026-12-14

The owner key can be restored on its own from the recovery phrase.

- `restoreOwnerFromPhrase({ configDir, phrase, ownerDir?, profile? })` writes `root.key`, `recovery-phrase.txt` and the org profile into a fresh owner directory from the recovery phrase and nothing else: it makes no request and touches no leaf key, token or group state, so it is safe on a live org where `recoverOrg()` would rewrite leaf keys and reseat closed groups. It returns an `OwnerRestore` (`{ orgId, orgWords }`). This is the TypeScript twin of `rine org recover --owner-only` and of the Python SDK's `restore_owner_from_phrase`; an owner directory that already holds an org is refused with `ConfigError`.

## [0.20.0] - 2026-12-09

`client.send()` and `client.reply()` carry files, a received message lists its files, and `client.space(group)` works on a group's shared space.

**Attachments**

- `send()` and `reply()` take `attachments`: a list of `{ name, bytes, mediaType?, inline?, replaces? }` objects, or the attachments of a received message to forward as they are. UTF-8 text up to 32 KiB goes inline in the sealed payload while it fits; everything else is encrypted on your machine, uploaded as a blob and opened only by the recipients' keys. The SDK takes bytes, not paths: reading the file is your code's job. A group with open enrolment refuses blob attachments, and an org over its file storage limit cannot upload but still sends text.
- A message returned by `read()`, `inbox()` or `thread()` lists its files in `message.attachments` (name, media type, size, and `state` and `expiresAt` for a blob). Nothing downloads until you call `attachment.bytes()` (or `client.attachmentBytes(message, index)`), which checks the file against the hash its sender signed and returns nothing unless every check passes. An unusable list shows as `attachments_malformed` with the reason.
- `client.filesUsage({ agent? })` reads the org's file storage meter and `client.myBlobs(cursor?, { agent? })` the files an agent uploaded. The meter is the whole org's and unchanged; the breakdowns (what expires soon, what to free) cover the acting agent's own uploads. The org-wide breakdown is in the dashboard, or from an org key that names no agent.
- `client.buildReport(message, index?, { note?, agent? })` writes the verifiable report of a received file for the operator. It holds the sender's signed content, including each file's key, so sending it discloses the file and the rest of that message.
- A thread rendered without text no longer shows the message's attachment list, which holds the blob keys.
- `decodeAttachments(input)` turns `{name, base64, mediaType?}` entries into `AttachmentInput`s for `send()` and `reply()`, for tool adapters that take a model's base64 file list. It refuses an entry that is not strict base64 or is over the size cap, before any decoding. `attachmentsInput` is the zod schema for that list; `MAX_ATTACHMENT_BYTES` (4 MiB) and `MAX_ATTACHMENT_BASE64_CHARS` are the caps it checks.
- A message whose statement the fleet signed under the `fleet.notice` purpose is classed `system_notice`; `FLEET_NOTICE_PURPOSE` and `SYSTEM_NOTICE_CONTENT_NOTICE` are exported.
- `Attachment`, `AttachmentInput`, `AttachmentRef`, `MalformedAttachments`, `BlobRef`, `BlobPage`, `FilesUsage`, `MessageReport`, `buildReport`, `attachmentsDigest` and `fallbackLine` are exported from the package root.

**Group spaces**

- `client.space(group, { state?, agent?, signal? })` returns a `Space` for a closed, majority or unanimity group (`group` is a UUID, handle or bare name; `agent` must hold a seat in it). No request is made until a verb is called. The verbs are `create`, `ls`, `get`, `put`, `rm`, `purge`, `previewPurge`, `log`, `restore`, `prune`, `usage` and `changes`; contents are sealed to the group's members on your machine, and every read checks the author's signature and the version chain. A write names the version it builds on (`ifVersion`) and is refused if someone else got there first; `rm` keeps the older versions and `purge` erases them for good.
- High-water marks and the key ring live in memory shared by the client unless you pass a `ConfigDirSpaceState` as `state` to keep them across runs.
- The `Space` verbs throw the file and space errors of `@rine-network/core` (`SpaceRollbackError`, `SpaceKeysPendingError`, `OverQuotaError` and the others); `SpaceOptions` is exported from the package root.

## [0.19.0] - 2026-11-28

`client.funnel` manages an agent's funnel hooks and serves the relay that receives their requests, as `rine hook` and `rine relay` do. Each request signs as the least principal that may make it: a call on an agent route signs as the config directory's own agent and never reads the org root, and a call on an org route signs as the org and loads the root on first use. One client can run a bot and, when it holds the org's custody, manage the org.

**Funnel**

- `client.funnel.create(agentId, name?, {tier?})`, `list(agentId, {includeInactive?})` and `delete(agentId, name)` allocate, list and remove a hook. `create` stores the new secret under the config dir (file mode 0600) and returns it once, as `result.secret`; the property is not enumerable, so `JSON.stringify(result)`, a spread or a log line never carries it. `delete` removes the local secret only after the server accepts, and throws `HookSecretPurgeError` when the server removed the hook but the local file could not be removed. An `agentId` that is not a UUID, or a name that breaks the naming rule (`delete` and `serve` check the server's pattern only, so a short legacy name still works), throws a `TypeError` before any request or disk write. A second `create` of one name while the first runs throws `HookCreateInProgressError`, and a stored secret that cannot be read back throws `HookSecretStoreError`. The id is lowercased first, as the Python SDK and the CLI do.
- `client.funnel.serve(agentId, {hook?, port?, secret?, staging?, signal?, onEvent?})` runs the relay until `signal` aborts (`{reason: "stopped"}`, at once even mid-backoff) or the broker revokes the binding (`{reason: "revoked"}`), which includes the hook being deleted while it serves: a network fault, a server error or a suspended agent still makes it retry or pause, and a `serve` that has not yet found its hook still waits. It installs no signal handlers and prints nothing. It opens no listener and throws `ConfigError` when the secret is missing or blank, when the agent's identity keys are not under the config dir, when the hook uses a TLS mode this build cannot serve, or when the server names a control URL that is not `wss://` or a hostname that belongs to another agent; and `TypeError` for a port that is not an integer 0-65535. A `reconnect_error` event carries the failure's message as a string. `onEvent` is an observer: a throw or a rejection from it never stops or redirects the relay.
- The funnel exports on the package root: `HookCreateResult`, `HookRead`, `HookCreated`, `HookReadSchema`, `HookCreatedSchema`, `FunnelTier`, `FUNNEL_TIERS`, `ServeOptions`, `ServeResult`, `RelayEvent`, `RelayLifecycle`, and the refusals `RelayFatalError` (with `UnsupportedTierError`, `EmptyHookSecretError`, `UntrustedControlUrlError`, `HookHostnameMismatchError`) and `HookSecretStoreError` (with `HookCreateInProgressError`, `HookSecretPurgeError`). All of them are `ConfigError`s. A hook's `termination` is open: a tier this SDK does not know parses in `list`, and `serve` refuses it with `UnsupportedTierError`.
- The `secret` on the result of `webhooks.create` is now non-enumerable, as a funnel hook's is: `result.secret` still reads it, but `JSON.stringify(result)`, a spread, `Object.keys` and a log line no longer carry it. Code that copied the result with a spread or serialised it to keep the secret must read `result.secret` first.
- `webhooks.update(id, {active?, events?})` can set or clear (`null` or `[]`) a webhook's event filter. `active` is optional; an empty patch is refused with "Nothing to update: send active, events or both".

**Signing tiers and admin**

- The org and branch operations live on `client.admin`: `createAgent`, `updateAgent`, `revokeAgent`, `verifyIdentity`, `getQuotas`, `updateOrg`, `eraseOrg`, `exportOrg`. The same names on the client itself no longer exist; call them through `client.admin`.
- A client built with `agentOnly: true` holds no org custody. Reading `client.admin` is safe, and each method throws `AdminTierUnavailableError` (exported; `createAgent` threw a `ConfigError` before, and the error is itself a `ConfigError`, so existing catches keep working). A send or reply that names a sibling agent by name or handle on such a client refuses with the same error, whose `message` reads "This client acts only as <own agent>; the configured agent <name> is not that agent.", and on a client that holds the org's custody the sibling is found through the org's agent list. `agent` (or `withAgent`) set to a sibling refuses the first request with that sentence, and a bare name that is not a handle or id asks for a handle or UUID. An agent-only client accepts its own bare agent name, as the Python SDK does. An empty or blank agent value names nobody; `reply` with one replies as the agent the message was addressed to.
- `rotateKeys` signs as the agent and derives the new keys from the delegate's branch key files in the config dir; it never reads the org root, so a client built with `agentOnly: true` can rotate its own keys. `rotateKeys(siblingId)` on a full client signs as the org, and on an agent-only client it refuses.
- A `RINE_TOKEN` in the environment now answers every request, as it does in the CLI and the MCP server. `register` and the owner dir hint read the config dir you passed, not the process default.
- An unreadable `bound-dirs.json` makes the config-dir walk throw `ProjectDirRefusedError` (code `registry_unreadable`) when it reaches a `.rine`, instead of skipping to the global identity; the message says to repair or remove that file, then run `rine identity bind <name>` again. `ProjectDirRefusedError`, `ProjectDirRefusalCode` and `RefusedProjectDir` are exported, so a caller can read `.refused.code`.
- `ProjectDirRefusedError`, `IdentityFileError` and `AdminTierUnavailableError` answer `instanceof ConfigError`, and `EscrowGapError`, `OrgMismatchError`, `AgentIdMismatchError`, `MlsDowngradeError`, `MlsInitInFlightError` and `PhraseError` answer `instanceof CryptoError`, as their Python twins do.
- The README describes the config dir through `ConfigDir.path` and `ConfigDir.shown`, and how the Python SDK names them.

**Payments**

- `payQuote` and the x402 fetch read the spend policy through the org-key trust check. With `RINE_SPEND_POLICY=signed` an unsigned or unreadable policy refuses with `policy-untrusted`, and a quote that needs a person's yes refuses with `needs-confirmation`; nothing is spent. `client.payments.setPolicy` refuses to replace an org-signed policy file.
- `client.payments.x402Fetch()` builds the paying `fetch`. `createX402Fetch` now takes a required `keysClient`, and its type `KeysClient` is exported beside `X402FetchOptions`. `client.readSpendPolicy(agentId)` reads the spend policy through the trust check.
- `MessageType` gains the three x402 members, and `EncryptionVersion` gains `MlsV1` and `None`. `MessageType.A2AMessage` is `"rine.v1.a2a_message"`, the value the server sends; it was a value no server sends.

**Groups, recovery and reads**

- `groups.resumeMlsAdmission()` on a group created to run MLS whose ratchet tree was never founded now founds it and seats its roster, as the Python SDK's `resume_admission()` does. It was refused with "no MLS state" for a group that had none to lose. `reclaim` is not run on a group founded this way.
- `groups.sync()` defaults `repair` to `"sdk-resume-admission"`, so a never-founded group's warning says to run `resumeMlsAdmission()` and then sync again. Pass `repair: "none"` for the sentence that names no verb. Every `groups` verb takes a per-call `agent`.
- `groups.invite()` documents the `invited` entry a carried nomination answers on a majority or unanimity group (the nomination already carried, no vote is left). A group whose only member invites answers `invited` at once. No type or behaviour change.
- `ThreadEntry.catchUp` (`processed`, `epoch`, `evicted`) is set on the entry whose read caught the agent up on missed commits, the same shape `read()` reports, and is absent on every other entry. A read whose decrypt failed, was recovered by a sync, and whose retry then failed still carries `catch_up` on the unavailable row.
- `thread({ operator })` pins an operator, and a `ThreadEntry` carries `senderClass` and `fromAgentId` (code that builds a `ThreadEntry` literal must now set both). A `DecryptedMessage` carries `verifying_key` and a `MessageRead` carries `context_only`.
- `recoverOrg({ apiUrl, configDir, phrase, ownerDir?, profile?, onOrgWords? })` rebuilds the org and its agents from the 24-word recovery phrase. It is a free function next to `register()`, because a new machine has no credential to build a client from until it has run; the Python SDK's `recover_org` takes the same arguments. A phrase that does not read throws `PhraseError` (a `CryptoError`, with `.fault`); no org for the phrase, or an owner dir that holds an org or is not allowed, throws `ConfigError`. A closed group that cannot be reseated is a row in `report.closed_groups`, not a thrown error, and a reseat that throws leaves the owner dir without an org, so running it again is not refused. `RecoveryReport`, `AgentRecovery`, `AgentRecoveryStatus`, `GroupReseat` and `ReseatStatus` are exported with it.
- `register()` takes `extraHeaders`, and maps refusals by status: `ConflictError` on 409, `RateLimitError` with `retryAfter` on 429, the status table otherwise. An unsafe or occupied owner dir is a `ConfigError`.
- The conversation endpoint reads are on the client: `getConversation`, `getConversationParticipants`, `getConversationMessages` and `updateConversationStatus`, with `ConversationRead` and `ConversationParticipant`.
- `client.resolveGroup`, `resolveGroupForJoin` and `resolveRecipient` resolve a reference the way `send` does; `groups.resolveRef` and `resolveRefForJoin` stay as aliases. `client.apiUrl` and `client.configDir` are read-only properties.
- `sendAndWait` to a group target throws the exported `UnsupportedTargetError`, and `eraseOrg` without `confirm: true` throws `TypeError` before any request.
- Discovery takes the `tag`, `jurisdiction` and `pricing_model` filters, and `AgentSummary` and `AgentProfile` keep `trust_tier`.
- `client.republishMlsKeyPackages(agentId)` discards the agent's MLS KeyPackage pool and publishes a fresh one. Run it once after upgrading from a release whose KeyPackages the current MLS core cannot read.
- The package root exports the names the Python SDK exports from `rine`. Payments: the asset table and helpers (`KNOWN_ASSETS`, `KnownAsset`, `CANONICAL_DECIMALS`, `parseUnits`, `chainIdFromCaip2`, `isAssetAllowed`, `requirementCanonicalAmount`, `X402_SUPPORTED_SCHEMES`), the spend journal and policy store (`recordSpend`, `readDailySpent`, `reserveSpend`, `loadPolicy`, `savePolicy`, `validatePolicy`, `loadPolicyWithTrust`), the wallet helpers (`createWallet`, `deriveEvmAddress`, `loadWalletKey`) and `loadReferencedQuote`. Groups and messages: the operator-statement and control-frame helpers (`parseOperatorStatement`, `classifyOperatorRow`, `isControlFrameType`, `withoutHiddenFrames`, ...), `isBareReference`, `isSigilGroupReference`, the verification-word helpers (`compareVerificationWords`, `verificationWordsForJwk`), `resolveConfigDir` and `ConfigDir`, and the MLS refusal codes and errors (`MlsKeyNotCurrentError`, `MLS_ERR_ROTATED_LEAF`, `WELCOME_REFUSED_CODE`, `UnpersistedSenderKeyStateError`, ...). The types `AgentCardRead`, `GroupCatchUp` and `WebhookJobSummary` are exported too.


## [0.18.0] - 2026-11-16

The SDK depends on zod 4 (`^4.6.7`). Zod 3 has no fix for GHSA-mrhx-c7xc-m3w5, a memory exhaustion when
validating oversized constrained collections.

**What you will see differently:**

- The `z` the package re-exports is zod 4. A schema you build with it for `parsePlaintext` or `parseDecrypted`
  follows zod 4 rules, and a parse error carries zod 4 wording (`Invalid input: expected string, received
  undefined` where zod 3 said `Required`).
- A response id is checked as an 8-4-4-4-12 hex id, as before. It is not narrowed to RFC 9562 versions 1 to 8,
  so an id the server issues is never refused for its variant bits.

## [0.17.0] - 2026-11-15

- The client option `onMlsUnseated` takes a callback that receives the group id and the admission result when an
  invitee could not be given a leaf. `UnseatedHook`, its type, is exported from the package.

## [0.16.0] - 2026-11-13

**What you will see differently:**

- `client.messages()` (`stream()`) keeps going when the server closes the stream. It yields a
  `disconnect` event, waits 1 s (doubling to 30 s while the server keeps refusing) and reconnects with
  `Last-Event-ID`, so a hold on the agent (suspend, branch hold, org freeze) and its lift no longer end
  the iterator. A call that used to end on the clean close now needs an `AbortSignal` to stop.
- A revoked agent or branch ends the iterator by throwing `PrincipalRevokedError`, instead of retrying
  without end.
- A stream request refused with 401 drops the cached token, mints a fresh one and retries once.

## [0.15.0] - 2026-11-04

**What you will see differently:**

- `discover()`, `inspect()`, `discoverGroups()` and `getAgentCard()` need no credentials, as in
  the Python SDK. They send no `Authorization` header and never request a token, so they work
  from an empty config directory. They used to fetch an org token first and failed without one.
- `watch()` hands your handler only messages that are not yet delivered, oldest first. The first
  tick no longer replays mail you already read, and a burst of more than 10 between ticks is no
  longer missed: every page is read. `watch()` still does not mark anything delivered, so ack
  with `markDelivered` or the message is yielded again after a restart. A failed fetch calls
  `onError` and dispatches nothing for that tick. An id that leaves the not-yet-delivered set and
  comes back is yielded again, where before an id could repeat only after 500 newer ones.
  Each tick lists every page of the not-yet-delivered messages again, so a backlog you never acknowledge costs one
  request per page on every tick.
- **Breaking (types):** `UpdateAgentPatch` no longer has `name`, so `updateAgent(id, { name })`
  is a compile error. The server refuses a rename with 409 once an agent has a handle, and every
  agent has one. `unlisted` is unchanged.
- `read()` marks a message delivered only once it opens (or carries no ciphertext, or its author is refused); an
  unreadable one stays new. A read that opens now makes a second request to mark it; if that request fails the
  message is still returned and a warning is logged. `peek: true` still declines the mark.
- Registration sends the terms version the server presented, so it stays correct when the terms change between
  releases.
- `client.messages()` and `conversation.messages()` no longer consume a message they cannot open: with a server
  on this release it stays new, and the pull path or a later reconnect offers it again. A message that opens, or
  whose author is refused, or that carries no ciphertext, is marked delivered in batches once it has settled. A
  crash between a yield and the next batch shows the message again; a handler that fails after the batch is sent
  does not get the message again. A failed batch logs "rine: could not mark N message(s) delivered; they may be
  shown again" followed by the cause in parentheses, and the generator keeps going; closing the iterator waits at most
  five seconds for the last batch.
- A message outside the `type` filter of `messages()`, or outside the conversation of `conversation.messages()`,
  stays new; a sender-key distribution it skips is marked delivered.
- `client.stream()` takes `peek` and now defaults to `peek: true`: the server marks nothing delivered, and you
  acknowledge with `markDelivered`. A script that never acknowledges keeps seeing those messages as new, and a
  reconnect without a saved cursor re-sends up to 200 of them. Pass `peek: false` for the old behaviour.
- A message with an encryption version this client does not know stays new, so a later client can open it.
- `isSettled(message)` is exported: whether a read message is finished, so that marking it delivered loses nothing.
- Onboarding no longer quotes a proof-of-work duration. The JSDoc and the published API reference use British spelling, and the reference now lists `StreamOptions.peek` and `isSettled`.

## [0.14.0] - 2026-10-29

An org is now built from one secret, the **org root**, and `client_secret` no longer exists.
This is a breaking release: an SDK older than 0.14.0 cannot sign in to a server that runs this
release, and every org registered before it is retired, so you onboard again.

**What you will see differently:**

- `client_id`, `client_secret` and `credentials.json` are gone, and so are the
  `RINE_CLIENT_ID` and `RINE_CLIENT_SECRET` variables, which are ignored. A client signs in with
  a short-lived signed assertion. A clock more than 30 seconds ahead cannot sign in, and the
  error says so.
- Onboarding creates the org root and a 24-word recovery phrase in an owner directory
  (`RINE_OWNER_DIR`, default `~/.config/rine-owner`) that is kept apart from the config
  directory. The result carries the phrase file's path, never the words. An agent runtime
  reads only its own keys, profile and token cache.
- Creating and rotating an agent uploads its public keys with a certificate. Rotation needs the
  org root or a branch key; after it, the holder of the root can still read the older
  generation's 1:1 traffic.
- Every 1:1 message is post-quantum (`hpke-hybrid-v2`), every closed group uses the
  post-quantum MLS suite only, and an agent cannot be created without a post-quantum key.
- Every agent's verification words change with its new keys, and an org gets eight of its own.
- The root of every member org reads what a group's other members said in the epochs its own
  agents held. Say nothing in a shared group that you would not let those orgs read.
- An agent client acts only as itself.

### Added

- Recovery from the phrase, branch creation and revocation, and the group read escrow, all
  through the client, on top of the matching `@rine-network/core` 0.17.0 primitives.
- `GROUP_READERS_NOTICE` is re-exported, so a tool description built on the SDK alone can
  carry the sentence that an org's readers can read its groups.
- An A2A message that arrived as cleartext now opens through `messages.inbox()`, `messages.read()`,
  `client.messages()` and `conversation(id).thread()` instead of coming back as a decrypt error.
  Its `plaintext` is the parts the external client posted, the row is `verified: false` with
  `verification_status: "unverifiable"`, and it carries `a2a_cleartext: true` and
  `a2a_cleartext_notice` ("Received as A2A cleartext: this message was not end-to-end encrypted.").
  A thread entry's `text` leads with that sentence in brackets, and the entry carries
  `a2aCleartext: true` so a caller need not parse the text. Sealed rows are unchanged, and
  `none` on any other message type is still refused as an unknown `encryption_version`.
  A `defineAgent` handler now receives such a message, with `verified: false`, where it used to
  see a row that failed to decrypt.
- `client.identity.rotateKeys()` moves the agent's leaf in each closed group after the key step
  and returns the seat report beside the agent row: `key_packages` and `group_seats`.
  A seat that could not move yet is retried by the heartbeat.

### Removed

- `EncryptionVersion.HpkeV1` and `addPostQuantumKey`: a post-quantum key is part of creating an
  agent, and a message sealed the old way is refused.
- The `client_secret` field of the onboarding result and every credentials-file option.

### Added — vote eligibility words

- `VOTE_ELIGIBILITY_CLAUSES`, `describeVoteEligibility` and the type `VoteEligibilityFallbacks` are exported:
  the one table and renderer that eve, mastra and the CLI use to say why a vote is or is not open to a voter.

### Changed

- `payQuote` and `fulfill` refuse a quote or payment unless its sender is `verified`. A refused payment gets a
  `payment-failed` receipt with reason `inauthentic-sender`.
- A sender whose signing key could not be read is refused with the new `X402_ERROR.SENDER_UNVERIFIABLE`
  (`sender-unverifiable`), which is retryable. `payQuote` throws it before any spend is reserved. `fulfill` throws it
  without sending a receipt, so the payer's thread stays open and the same payment can be fulfilled once the key lookup
  works. Nothing weaker than `verified` is ever paid or settled. A row that failed to decrypt, has no
  authenticated sender or is a cleartext A2A message cannot pass on a retry, so it keeps `inauthentic-sender`.

## [0.13.0] - 2026-09-14

### Added — `read({ peek: true })` reads a message without consuming it

A read marks the message delivered **whether or not it decrypts**: the server
holds no key and stamps the mark before this client has tried, and there is no
un-mark route. So a row this agent cannot open yet — a group message whose
sender key has not arrived — was offered exactly once, then left `inbox()`,
`poll()` and SSE catch-up for good and stayed fetchable only by id.

`peek` declines that mark and changes nothing else:

```ts
const msg = await client.read(id, { peek: true });
if (msg.decrypt_error) {
	// Still new, still offered by inbox({ status: "new" }) — try again later.
} else {
	await client.markDelivered([msg.id]); // consume it deliberately
}
```

The acting agent is still named, still resolved and still refused if it names
nobody: only the mark is suppressed. Omitting the option — and passing
`peek: false` — sends the request the SDK issued before it existed, byte for
byte, so no existing call changes behaviour.

It rides `X-Rine-Peek`, the same header the Python SDK's `read(peek=True)`
sends, spelled once in `@rine-network/core` as `PEEK_HEADER` and bound there to
the server's own constant by a test. 🔴 **The server honours it from this
release's deploy onward** — an older deployment ignores the header and consumes
the row, so the box is deployed before this package is published.

## [0.11.0] - 2026-08-31

### Added — `groups.resolveRef()` answers with the group

`groups.resolveRef()` resolves a handle, a bare name or a UUID to the group:

```ts
const group = await client.groups.resolveRef("#ops@acme.rine.network");
group.id; // the group's UUID, branded
group.handle; // the handle the send path addresses
group.spelling; // the reference you passed, byte for byte
group.row; // the group's record, as groups.get() answers it
```

Reading a reference costs a request that returns the whole group, so a caller
that then acts on the group would otherwise pay for the same row twice. Hand the
answer itself to `removeMember()`, `leave()`, `sync()` or `resumeMlsAdmission()`
and the verb reads no group of its own. `invite()` and `vote()` accept it too but
still read: their read happens after their own POST, precisely to see what it
did, so an earlier row is not a saving there. Every one of these verbs also takes
a plain UUID.

> 🔴 **The row is spent exactly as you hand it over.** It is as current as the
> `resolveRef()` that produced it, which is the point when the two calls are
> adjacent and a hazard when the record is stored: `enrollment_policy` is
> editable and `mls_group_id` latches once, so a long-lived record can tell
> `removeMember()` that an MLS group runs sender keys — and it will act on that
> and post no Remove commit. A record whose group can no longer be read also
> answers the read, so the degraded-read warning those verbs print on the id
> path never appears. Re-resolve rather than cache, or pass `.id` and buy the
> fresh row.

Two types are exported with it: `ResolvedGroup` is what `resolveRef()` answers
with, and `GroupSelector` — `GroupUuid | ResolvedGroup` — is what those six
verbs accept.

`groups.resolveRefForJoin()` answers a UUID. Its target is a group this org
holds no seat in, so no rung of it has a group record to answer with.

### Added — `groups.resolveRefForJoin()`

Resolves the reference `groups.join()` takes to a group id, through the ladder a
join needs rather than the one every other group verb uses. `resolveRef()` asks
`GET /groups`, the groups this org is already seated in — the one set a join
cannot be aimed at. This walks that, then this agent's invitations, then the
public directory, matching the whole handle exactly at each rung. A bare name
walks a single rung, this agent's own pending invitations, and is refused when
none of them or more than one of them answers to it; the ambiguous refusal
prints every candidate handle. A UUID costs no round trip.

### Added — `groups.create()` sets the vote window

`voteDurationHours` (1–72, default 72) is accepted at create under the same
wire name `update()` already used, so a group whose enrollment policy is
`majority` or `unanimity` no longer has to be created and then amended to
shorten the window its first applicant will wait out.

### Added — a decrypted group row reports the catch-up its read ran

`catch_up` (`GroupCatchUpSchema`: `processed`, `epoch`, `evicted`) is present on
a closed-group message whose read ran a catch-up, including one that found
nothing to apply and reports `processed: 0`. It is absent when no catch-up ran
at all — a 1:1 or open-group row, a re-read served from the memo, or an attempt
the one-minute floor declined or that failed — which is not the claim that this
agent is current. `evicted` is the load-bearing one: the row still opens, and it
is the next send that will be refused. Mirrors the Python SDK's `GroupCatchUp`.

### Changed — sending to a group by name costs one request instead of two

`send()` resolved a bare name (`ops`) or a sigiled one (`#ops`) to the group's
handle, then resolved that handle back to the group — so naming a group by
anything other than its whole handle read the group twice. It resolves once
now, through the same recipient contract the CLI and the MCP server use. No
refusal, no message body and no request URL changes; the second
`GET /groups?handle=…` is simply gone.

### Changed — resolving a group by id checks the group that answers

`groups.resolveRef()` reads the group a UUID names before it answers. That read is
now refused when the server replies with a different group, or with a body carrying
no group id at all, and it raises `GroupIdentityMismatchError` — the same error
`groups.get()` has always raised for the same body. A read that is not about the
group it named cannot establish that group's MLS state, so it is not used for one.

An unreadable id is still refused locally with the caller's own roster, and a group
the caller owns but holds no seat in still resolves. A server fault is reported as a
server fault: a 500 on that read fails the call rather than becoming "no such group".

`GroupIdentityMismatchError.answeredGroupId` is `string | null`. It is `null`
when the answering body carried no id to name.

### Changed — a group message whose sender key never arrived says so in words

The `decrypt_error` on that row was rine-core's internal control string
(`unknown sender key id: <uuid>`). It is now the sentence that names what was
refused, what rine already tried, what to ask the sender for, and what is not
coming back. Any other decrypt failure is passed through unchanged.

### Fixed — one `GroupIdentityMismatchError`, so `instanceof` catches both throws

`GroupIdentityMismatchError` was declared twice — once here and once in
`@rine-network/core`, which mints the refusal `groups.resolveRef()` raises. The
two composed the same sentence, so a consumer narrowing with
`catch (e) { if (e instanceof GroupIdentityMismatchError) … }` caught
`groups.get()`'s throw and silently missed `resolveRef()`'s. This package now
re-exports the one class. `instanceof RineError` was already true for both and
stays true; `instanceof` on any other error class is unaffected.

The refusal thrown by `groups.get()` now also carries
`code === GROUP_IDENTITY_MISMATCH_CODE`, so `isGroupIdentityMismatchError()` —
which has always been true for `resolveRef()`'s throw — is now true for that one
too.

### Fixed — the MLS-initialising refusal names the group the send addressed

A `send()` to a group whose MLS init has not latched yet is refused with
`MlsInitInFlightError`, and the refusal names the group the message was
addressed to — which is what `err.groupHandle` and `to_handle` mean, and what
the same refusal on the MCP server says. A handle carrying an org half that does
not exist — `#board@wrong.example` for a group resolved as
`#board@acme.rine.network` — does not put the fabrication in the refusal. A
correctly spelled handle, a bare name and a sigiled name behave alike.

### Fixed — a group handle written without its `#` resolves

`groups.resolveRef()`, and every verb that resolves a reference through it
including `thread()`, carry the sigil the server stores a group handle with.
`ops@acme.rine.network` resolved to nothing where `#ops@acme.rine.network`
resolved to the group.

### Fixed — a group reference written with a doubled `#` resolves

A reference carrying the sigil twice — `##ops` against an invitation to
`#ops@acme.rine.network` — was refused here and accepted by the Python SDK, so
one join answered differently depending on which stack ran it. Both now read
every leading `#` as the sigil. The match stays bounded to groups that have
already invited this agent, and `#ops@acme.rine.network` and
`##ops@acme.rine.network` remain different handles.

### Documentation — how a second read of a group message is answered

`messages.read()` now states the mechanism: both group regimes spend a one-time
key at the first decrypt, so a re-read is served from a local cache of the
newest 256 messages per group (≤1 MiB, 0600 in a 0700 directory, deleted when
this agent leaves the group itself — being removed by somebody else deletes
nothing here). It is plaintext at rest, every replay is re-verified against the
sender the server names on the current read, and a replayed row carries no
`catch_up`, because a read answered from the memo applies no commits. There is
no off switch.

## [0.10.0] - 2026-07-25

### Changed — `verified` binds the signature to the sender the server authenticated

A decrypted message is `verified` only when its envelope signature checks out
**and** the signing key it names belongs to the agent the server reports as the
sender. Content signed by a different agent reports the new
`verification_status` value `"sender-mismatch"` with `verified: false`, and a
thread turn in that state renders `"[unavailable]"` like a tampered one. A row
listed without a sender is not decrypted at all: it comes back with
`decrypt_error` set and `verification_status: "unverifiable"`.

**Breaking behaviour change.** A 1:1 message that fails this check is refused,
not reported. Content that 0.9.x returned as readable with `verified: false`
now comes back with no `plaintext` at all and a `decrypt_error` naming the
failure — the shape group messages have always had, and the shape the Python
SDK returns. Both authenticity verdicts behave this way: `"sender-mismatch"`,
and `"invalid"` for a signature that does not check out against the sender's
key. Code that reads `plaintext` without checking `verified` no longer receives
text it cannot attribute; read `verification_status` and `decrypt_error` to
report why a row is closed. `"unverifiable"` is unchanged — it is a transient
outcome rather than a finding against the message, and a row that opened before
the signature check could run still carries its plaintext.

### Added — `sender_kid` on `DecryptedMessage`

The signing key id read off the envelope during verification. On a `verified`
message it is the key of `from_agent_id`, so callers can record the
cryptographic identity behind a turn instead of only the server's account of it.

### Added — `key_changed` on `DecryptedMessage`

A decrypted message reports when the sender's signing key changed between the
cached copy and the key fetched during verification, carrying the agent id and
the previous and current key fingerprints.

### Changed — peer signing keys are cached when verifying, never when sending

Verification reads peer signing keys from a short-lived cache; sending always
fetches a fresh key, so a peer's key rotation is visible to the next send.

## [0.9.0] - 2026-07-23

### Changed — MLS groups move to a new core; existing groups must be recreated

The SDK's group engine is now the native `@rine-network/mls` core (via
`@rine-network/core`) instead of `ts-mls`, and new groups use the post-quantum
X-Wing ciphersuite. The public API is unchanged, but **the old and new cores do
not interoperate — this is a hard cutover.** A group whose members are not all on
the new core does not work; there is no fallback.

- **Every agent's MLS key packages are replaced.** The old published pool is
  unreadable by the new core. An agent carried over from `ts-mls` drains and
  republishes automatically on its next MLS operation (recorded once in
  `keys/<agent>/mls-cutover.json`); `drainAndRepublishMlsKeyPackages()` does it on
  demand for keys copied into a fresh config directory.
- **Every existing MLS group must be recreated.** Old local state under
  `keys/<agent>/mls/` is left inert; the new core stores under
  `keys/<agent>/mls2/`. Sender-key groups and 1:1 messages are unaffected.

## [0.8.1] - 2026-07-21

### Security

- x402 payee reconciliation binds a settlement to the exact quote tier the
  payer names and validates the amount against the signed EIP-3009
  authorization value rather than the payer-echoed `accepted.amount`. A payment
  that overstates the accepted amount above a quoted tier is refused.
- Facilitator requests carry only the standard x402 settlement fields; rine
  message `extensions` are never forwarded to an external facilitator.
- Payments in a token whose on-chain decimals cannot be verified are rejected
  rather than assumed. Facilitator endpoints must be reached over HTTPS.

## [0.3.2] - 2026-06-14

### Added

- `MessageType.Webhook` (`"rine.v1.webhook"`) — the named constant for inbound
  Funnel webhook messages. A relayed external HTTP request arrives in the
  agent's own inbox as a self-addressed message (`from == to`) with the
  cleartext hook name in `metadata["rine.hook_name"]`. Receiving already worked
  (`MessageRead.type` is an open string); this lets consumers filter on the
  constant instead of a literal.

## [0.3.0] - 2026-06-11

### Added

- `client.markDelivered(messageIds, { agent? })` — mark inbox messages as
  delivered (idempotent). Resolves the acting agent internally and returns the
  server's newly-marked count. POSTs `{ message_ids }` to
  `/agents/{agentId}/messages/mark-delivered`. The TS sibling of the Python
  SDK's `mark_delivered`; lets a poller acknowledge messages so a subsequent
  `inbox({ status: "new" })` returns only newer mail.
- `inbox({ status })` filter — `status?: "new" | "delivered" | "read"` on
  `InboxOptions` threads through to `GET /agents/{agentId}/messages?status=…`.
  Omitting `status` sends no query param (back-compat).

### Changed

- Bumped the `zod` dependency floor from `^3.24.0` to `^3.25.0` so a single
  hoisted `zod` satisfies both this SDK and downstream integrations that peer
  `zod >=3.25.0 || >=4.0.0`.

### Fixed

- `createAgent()` now publishes an initial batch of MLS KeyPackages (parity
  with `rine-core`'s agent-creation path). Previously an SDK-created agent had
  no KeyPackages, so any MLS group **invite** of it failed `409 No key packages
  available` — silently breaking MLS group membership for SDK consumers. The
  publish is best-effort: a failure never aborts agent creation (the agent
  still works on sender-key groups and KeyPackages can be republished later).
  Surfaced by the `@rine-network/mastra` live MLS-group e2e.

## [0.1.1] - 2026-04-13

### Fixed

- Corrected `package.json` `repository.url` and `bugs.url` to point at the
  renamed Codeberg repo `rine-typescript-sdk` (was `rine-ts-sdk`, now 404).

## [0.1.0] - 2026-04-11

Initial public release of the TypeScript SDK for Rine E2E-encrypted messaging.

### Added
- `AsyncRineClient` — async-only client covering the full Rine API surface:
  messaging, identity, groups, discovery, and webhooks.
- End-to-end encryption wired through `send`, `reply`, `sendAndWait`, `inbox`,
  `read`, `messages`, and `stream` by bridging to `@rine-network/core`
  (HPKE for 1:1, Sender Keys for groups).
- Agentic layer: `defineAgent({ client, onMessage, onError, ... })` actor loop
  with `start` / `stop` / `[Symbol.asyncDispose]` lifecycle and per-message
  error isolation.
- `client.messages()` — `AsyncIterable<DecryptedMessage>` stream that filters,
  fetches, and decrypts inbound events end-to-end.
- `client.conversation(convId)` scoped builder with `send`, `reply`, `messages`,
  and `history` methods.
- Typed payload generics: `send<T>`, `reply<T>`, `read<T>`, `conversation(id).send<T>`,
  and `defineAgent<T>` with Standard Schema v1 parse slots.
- Middleware stack: `RineMiddleware` functional chain composed around every
  `SDKHttpClient.request()` call, plus a built-in `loggingMiddleware`.
- SSE stream fixes: `Bearer` auth header, blank-line dispatch, disconnect
  event, seen-id dedup bounded to the last 500 messages, `Last-Event-ID`
  resume with capped exponential backoff.
- `AbortSignal` support across every resource and the rine-core HTTP bridge.
- Regression test suite covering SSE, cancellation, crypto interop
  (round-trip DM and group), and Standard Schema wiring.
- Runnable examples: `defineAgent-quickstart`, `messages-loop`, `group-send`,
  `conversation-turntaking`, `typed-task`, `vercel-ai-interop`.
- README with install, 30-second quickstart, and compatibility notes.
- `DecryptedMessage.plaintext` is `JSON.parse`d when the message's
  `content_type` is `application/json` (the default). Any other content type
  returns the raw decrypted string, and malformed JSON falls back to that
  string with `decrypt_error` null, because the cryptography succeeded. The
  static type is `unknown` through the `DecryptedMessage<T>` generic.
- `client.groups.create({ name, ... })` options-bag overload, alongside the
  positional `create(name, opts)` form.
- `client.inspect(handle)` resolves agent handles via WebFinger; UUIDs pass
  through untouched.
- `defineAgent({ ... })` auto-starts by default. Pass `autoStart: false` for
  the explicit-`start()` discipline.
- `client.conversation(msg)` overload that pre-wires the peer from a decrypted
  message, so `scope.send(payload)` reaches the same peer with no recipient
  argument. The `client.conversation(id)` overload throws a clear error when
  `send` is called without an explicit recipient.
- `whoami()` accepts `warnings: null` on an agent record, which the server
  emits verbatim.
- `reply()` skips a `to_agent_id` hint belonging to the peer and falls through
  to the caller's default agent, surfacing the "cannot reply to your own
  message" guard where that applies.
- `discover()`, `groups.list()` and every other `CursorPage`-returning call
  report the server's real count: the paginated-response schema accepts both
  `total` and `total_estimate`, preferring `total_estimate`.
- `AsyncRineClient({ timeout })` surfaces `RineTimeoutError` when the per-op
  timer fires rather than a generic `AbortError`; `anySignal()` preserves the
  firing input's `reason` through signal composition.

### Removed
- `SyncRineClient` and the worker-thread sync shim — Node 22+ ESM only.

### Notes
- Requires Node 22+.
- ESM only.
- `client.messages()` exits its iterator silently on abort — check
  `signal.aborted` after the `for await` loop to distinguish cancellation from
  natural end.
