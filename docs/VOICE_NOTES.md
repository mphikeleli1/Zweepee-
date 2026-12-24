# WhatsApp voice notes

Voice notes are a transport modality, not a separate assistant. The Worker:
1. Retrieves the media metadata using the WhatsApp media ID and bound phone-number ID.
2. Downloads the short-lived media URL immediately with the WhatsApp access token.
3. Rejects unapproved hosts, unsupported audio MIME types, files above 16 MiB, size mismatches and SHA-256 mismatches.
4. Sends the in-memory bytes to Workers AI `@cf/openai/whisper-large-v3-turbo` for transcription.
5. Passes the transcript as `VOICE_TRANSCRIPT` through the same Core interpretation gateway used by typed messages.

No raw voice bytes or temporary media URL are persisted in task records. Transcription failure is fail-closed and does not create an action.

The model's current Cloudflare documentation lists multilingual transcription and zero data retention: https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/

WhatsApp media retrieval is a two-step process (media ID to temporary URL, then authenticated binary download); Meta's official collection documents the media retrieval endpoint: https://www.postman.com/meta/whatsapp-business-platform/request/ptjyi84/retrieve-media-url

This implements voice notes only. Live two-way calling, interruption handling and streaming voice sessions are separate work and must still use the same Core authority.
