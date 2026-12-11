## ADDED Requirements

### Requirement: Updates relay for the iPhone
The system SHALL publish the unseen Astral updates from the desktop to the Wave relay and SHALL let the iPhone read them and acknowledge them through the relay, without the iPhone holding the Astral token.

#### Scenario: iPhone reads a published update
- **WHEN** the desktop has published an unseen update and the iPhone calls `GET /api/relay/updates` with `RELAY_TOKEN`
- **THEN** the response contains only `id`, `title`, `message` and optionally `date`, with `Cache-Control: no-store`

#### Scenario: Acknowledgement is global
- **WHEN** the iPhone acknowledges an update, the desktop forwards it to Astral and the relay confirms `forwarded`
- **THEN** the update disappears from the relay and from the desktop

#### Scenario: Astral fails while forwarding
- **WHEN** Astral does not answer 2xx to `/v1/updates/ack`
- **THEN** the acknowledgement is not marked `forwarded` and is retried on the next poll

### Requirement: Publish token separation
The system SHALL require `RELAY_PUBLISH_TOKEN` for publishing updates, reading pending acknowledgements and confirming them; the endpoint MUST answer 404 when the token is not configured and 401 when it does not match. `RELAY_TOKEN` SHALL only allow posting errors, reading updates and acknowledging published updates. `RELAY_PUBLISH_TOKEN` MUST NOT be present in any iOS build.

#### Scenario: iPhone token cannot publish
- **WHEN** a client with only `RELAY_TOKEN` calls `PUT /api/relay/updates`
- **THEN** the response is 401 and the published list does not change

### Requirement: Bounded relay payloads
The system SHALL limit `PUT /api/relay/updates` to 50 items and 64 KB with bounded text fields and SHALL reject unknown fields with 400. The system SHALL limit `POST /api/relay/updates/ack` to 1–50 string ids of 1–128 characters and 8 KB, answering 400 or 413 otherwise, and SHALL silently discard ids that are not currently published.

#### Scenario: Acknowledging an unpublished id
- **WHEN** the iPhone acknowledges an id that is not in the published list
- **THEN** the id is discarded, nothing is queued for Astral and the response is successful

### Requirement: Updates stored apart from errors
The system SHALL store updates and acknowledgements in `cloud/relay-updates.json`, separate from the error relay, so that error reads never return updates.

#### Scenario: Errors stay empty after publishing
- **WHEN** the desktop publishes updates and nothing else was reported
- **THEN** `GET /api/relay/errors` returns an empty list

### Requirement: Desktop forwards only allowed ids
The system SHALL forward to Astral `/v1/updates/ack` only the ids that appeared in the desktop's last `/v1/updates` and have no acknowledgement yet; other ids SHALL NOT cause any call to Astral and SHALL be confirmed as `rejected`.

#### Scenario: Foreign id in the relay
- **WHEN** the relay holds an acknowledgement for an id not in the last `/v1/updates`
- **THEN** the desktop makes no call to Astral and confirms the id as `rejected`

### Requirement: Updates shown as plain text
Clients that display relay updates MUST show title and message as plain text, without links, HTML or interpreted Markdown.

#### Scenario: Update with markup
- **WHEN** an update message contains HTML or a URL
- **THEN** the client shows it literally as text and nothing is interpreted
