# entitywitness-mcp - Official MCP Server for Signed US Contractor License & OFAC SDN Verification

[![Official MCP Registry](https://img.shields.io/badge/MCP_Registry-com.entitywitness%2Fentitywitness-4875ff)](https://registry.modelcontextprotocol.io/v0.1/servers?search=entitywitness)
[![entitywitness-mcp MCP server](https://glama.ai/mcp/servers/Eugene9D/entitywitness-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Eugene9D/entitywitness-mcp)
[![Live Endpoint](https://img.shields.io/badge/Streamable_HTTP-entitywitness.com%2Fmcp-20c997)](https://entitywitness.com/mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Zero-dependency MCP stdio bridge to **EntityWitness** ([https://entitywitness.com](https://entitywitness.com)): deterministic US vendor KYB, state contractor license verification (`265,000+` Florida DBPR active/suspended/probation records + NY/TX official Socrata feeds), and US Treasury OFAC SDN sanctions screening (`39,800+` rows) backed by Ed25519 cryptographic receipts.

- **Interactive Verifier (GitHub Pages):** [https://eugene9d.github.io/entitywitness-mcp/](https://eugene9d.github.io/entitywitness-mcp/)
- **County Building Permit CSV -> GC Sub Roster Mapper:** [https://entitywitness.com/permits](https://entitywitness.com/permits)
- **GC Subcontractor Bid-Intake Link Generator:** [https://entitywitness.com/bid-intake](https://entitywitness.com/bid-intake)
- **Construction Draw Conflict `.ics` Calendar:** [https://entitywitness.com/draw-calendar](https://entitywitness.com/draw-calendar)

## Quick Install

```bash
claude mcp add entitywitness -- npx -y github:Eugene9D/entitywitness-mcp
```

Or connect directly over Streamable HTTP: `https://entitywitness.com/mcp`.

## Live MCP Tools

| Tool | Cost | Description |
|------|------|-------------|
| `screen_ofac_sanctions` | `$0.25` USDC `x402` or credit | Screens an entity or individual against the official US Treasury OFAC SDN list (`39,800+` entries). |
| `plan_evidence` | **Free** | Returns an Ed25519-signed 15-minute spend-approval quote prior to paid verification. |
| `verify_us_vendor` | `$0.75` USDC `x402` (Base/Solana) or Stripe API key | Full multi-registry contractor license + OFAC SDN audit with Ed25519-signed compliance receipt. |

## Google Sheets & Excel Formula (`=IMPORTDATA`)

Check contractor license standing & expiry directly inside your construction draw or AP vendor spreadsheet:

```excel
=IMPORTDATA("https://entitywitness.com/v1/sheets/license?fl=CCC1337506")
```


## Glama MCP Directory & Online Inspector

[![entitywitness-mcp MCP server](https://glama.ai/mcp/servers/Eugene9D/entitywitness-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Eugene9D/entitywitness-mcp)

Browse **EntityWitness** on Glama ([MCP Server Listing](https://glama.ai/mcp/servers/Eugene9D/entitywitness-mcp) | [Remote Connector Listing](https://glama.ai/mcp/connectors/com.entitywitness/entitywitness)) where you can:
- Inspect every tool schema, safety annotation, and live quality score before installing.
- Test the live server online in your browser using the [Glama MCP Inspector](https://glama.ai/mcp/inspector).

## License

MIT - Operated by Play Rockets LLC, San Francisco, CA (`support@entitywitness.com`).
