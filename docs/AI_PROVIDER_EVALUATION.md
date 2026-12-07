# ANUBIS AI Provider Evaluation

Last reviewed: 7 December 2026

This document keeps AI inference providers separate from ANUBIS storage and database infrastructure. Supabase remains the source of truth; Cloudflare D1 is backup metadata only. Changing an inference provider must never move or duplicate the primary application database.

## Cost and deployment policy

- No provider may trigger a paid fallback, auto-top-up, credit purchase, or plan upgrade.
- A provider must fail closed when its free allowance or rate limit is exhausted.
- Do not send real personal memories, credentials, Gmail content, or production project data to evaluation providers. Use synthetic test prompts.
- Provider keys stay in server-side secrets. Never place them in PWA or Desktop client code.
- Do not switch production away from Groq until a candidate passes the evaluation matrix and Sir explicitly approves the change.

## Current provider status

| Provider | Current role | Published free allowance / condition | ANUBIS status |
|---|---|---|---|
| Groq | Production baseline | Free tier has model- and organization-specific rate limits. The Developer tier requires a payment method and uses pay-as-you-go billing. | Production uses `openai/gpt-oss-20b`. Keep on current tier; do not upgrade. |
| Cloudflare Workers AI | Secondary candidate | 10,000 Neurons per day included. On Workers Free, requests beyond the daily allocation fail; on Workers Paid, usage above the allocation is billed at $0.011 per 1,000 Neurons. | Direct model and multi-turn/tool-selection tests were previously successful. Not connected as a production fallback. |
| OpenRouter | Evaluation provider | Free plan has 25+ free models and 50 requests per day. Free model variants are rate-limited; buying credits increases the allowance, which ANUBIS must not do. | `anubis-openrouter-test` v3 is deployed with `verify_jwt=true`. It pins `nvidia/nemotron-3-ultra-550b-a55b:free` and requires a valid tool call in the tool-selection test. No automatic fallback or paid model is configured. The function has not yet been invoked. The isolated signed-in test page is available at `?provider-test=1`. |
| NVIDIA NIM | Future evaluation candidate | NVIDIA Developer Program gives no-cost hosted API access for prototyping. Availability and request limits vary by model; production deployment requires a separate production entitlement. OpenRouter also lists a free Nemotron 3 Ultra variant with tool-calling support, but it is an evaluation route, not a direct NIM production deployment. | Not connected or tested. Candidate only. |

## Providers not selected for the no-payment requirement

- Cerebras: the current Developer trial requires a valid payment method for its one-time promotional credit; subsequent usage is pay-as-you-go.
- Mistral API: Free mode does not include API inference usage.
- Hugging Face Inference Providers: current Free user documentation lists no monthly inference credits.
- GitHub Models: service retired on 30 July 2026.
- SambaNova: the current Free plan requires purchasing credits to make API requests.

Re-check official pricing and terms before any new provider is connected. Free allocations and model catalogs change.

## Required benchmark

Use the same synthetic test set for every provider:

1. **English:** short, natural assistant response; must not invent project access.
2. **Filipino:** natural Tagalog response, preserving local expressions.
3. **Taglish:** natural code-switching without forced translation.
4. **Conversation context:** remember a synthetic project status across turns.
5. **Tool selection:** produce a valid function call with the expected schema; selection must be separated from actual tool execution.

Record:

- requested and actual model ID;
- success/error and HTTP status;
- latency for each request;
- token usage and reported cost, if available;
- language match and naturalness;
- context retention;
- tool-call schema validity;
- free-tier limit and data-handling constraints.

## Production acceptance criteria

A candidate is eligible for a production proposal only if it:

- passes all five tests repeatedly, including Filipino and Taglish;
- produces valid tool-call arguments without inventing tool results;
- maintains conversation context reliably;
- meets the latency target established from the Groq baseline;
- has documented no-payment usage limits sufficient for the intended workload;
- can be disabled cleanly without breaking ANUBIS;
- does not require paid fallback or automatic credit purchase.

No provider switch is implied by passing this evaluation. Production remains on Groq until a separate change is approved.

## Official provider references

- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Groq billing FAQs: https://console.groq.com/docs/billing-faqs
- Groq rate limits: https://console.groq.com/docs/rate-limits
- Groq supported models: https://console.groq.com/docs/models
- Groq tool use: https://console.groq.com/docs/tool-use/overview
- OpenRouter pricing: https://openrouter.ai/pricing
- OpenRouter free models: https://openrouter.ai/collections/free-models
- NVIDIA NIM product FAQ: https://docs.api.nvidia.com/nim/docs/product
- NVIDIA NIM run-anywhere and licensing: https://docs.api.nvidia.com/nim/docs/run-anywhere
- Cerebras pricing: https://www.cerebras.ai/pricing
- Mistral API usage limits: https://docs.mistral.ai/admin/billing-usage/usage-limits
- Hugging Face Inference Providers pricing: https://huggingface.co/docs/inference-providers/pricing
