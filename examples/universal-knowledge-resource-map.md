# Universal knowledge resource map

Every resource from the two example files (the Gephi schema examples and the References list), in the `orgo-rmap` format. Open it in the orgonization viewer and click **Open resource viewer**, or paste the YAML into any note inside an `orgo-rmap` fence.

The full upstream map lives in [preaje/universal-knowledge-resource-map](https://github.com/preaje/universal-knowledge-resource-map).

```orgo-rmap
title: Universal knowledge resource map
resources:
  - title: "Universal knowledge resource map (repo)"
    link: https://github.com/preaje/universal-knowledge-resource-map
    description: "Mapping file to link and categorize all information resources. The local copy lives alongside the notes."
    subject: knowledge-management
    topic: resource-mapping
    media: repo
    source: 1st-party
    tags: [index, taxonomy]

  - title: "Gephi repository"
    link: https://github.com/gephi/gephi
    description: "Gephi is an open source graph analysis tool written in java."
    subject: software
    topic: code
    subtopic: graph-analysis
    media: repo
    source: 3rd-party
    tags: [graphs, visualization]
    specifiers:
      tool: gephi
      language: java

  - title: "Pi - Coding Agent"
    link: https://github.com/earendil-works/pi/tree/main/packages/coding-agent
    description: "A minimal, extensible terminal coding harness adapted via TypeScript extensions, skills, prompt templates and themes. Interactive, JSON/print, RPC and SDK modes; skips sub-agents and plan mode."
    subject: ai
    topic: agents
    subtopic: coding-agents
    media: repo
    source: 3rd-party
    tags: [terminal, harness, extensible]
    specifiers:
      tool: pi
      language: typescript

  - title: "Kiro - Spec-Driven AI IDE"
    link: https://kiro.dev/blog/introducing-kiro/
    description: "An AI IDE bridging vibe coding and production readiness through spec-driven development, with hooks for event-driven background automation."
    subject: ai
    topic: agents
    subtopic: coding-agents
    media: article
    source: 3rd-party
    tags: [ide, spec-driven, hooks]
    specifiers:
      tool: kiro

  - title: "RTK - Rust Token Killer"
    link: https://github.com/rtk-ai/rtk
    description: "A CLI proxy that cuts LLM token use by 60-90% by filtering and compressing command output before it reaches the model context."
    subject: ai
    topic: agents
    subtopic: context-management
    media: repo
    source: 3rd-party
    tags: [tokens, cli]
    specifiers:
      tool: rtk
      language: rust

  - title: "Open Design"
    link: https://github.com/nexu-io/open-design
    description: "An open-source alternative to Claude Design. Detects 16 coding-agent CLIs, with 31 composable skills and 72 design systems. Local-first and bring-your-own-key."
    subject: ai
    topic: agents
    subtopic: design
    media: repo
    source: 3rd-party
    tags: [design, skills]
    specifiers:
      tool: open-design

  - title: "GitHub Spec-Kit"
    link: https://github.com/github/spec-kit/tree/main
    description: "GitHub's open-source toolkit for spec-driven development, writing structured specifications that guide AI coding agents."
    subject: ai
    topic: agents
    subtopic: coding-agents
    media: repo
    source: 3rd-party
    tags: [spec-driven]
    specifiers:
      tool: github

  - title: "Dify"
    link: https://dify.ai/
    description: "An open-source LLM application platform with agentic workflows, RAG pipelines, model integrations and observability."
    subject: ai
    topic: platforms
    media: article
    source: 3rd-party
    tags: [rag, workflows, observability]
    specifiers:
      tool: dify

  - title: "AIChat - Model Config"
    link: https://github.com/sigoden/aichat/blob/main/models.yaml
    description: "The models.yaml from AIChat: available models, IDs, context lengths and capability flags across providers."
    subject: ai
    topic: platforms
    subtopic: model-reference
    media: repo
    source: 3rd-party
    tags: [models, config]
    specifiers:
      tool: aichat

  - title: "Claude Code Cheat Sheet"
    link: https://cc.storyfox.cz/
    description: "A reference card for Claude Code: shortcuts, slash commands, MCP server options and session and context management."
    subject: ai
    topic: agents
    subtopic: coding-agents
    media: article
    source: 3rd-party
    tags: [cheat-sheet, mcp]
    specifiers:
      tool: claude-code

  - title: "Agentic Misalignment - Anthropic"
    link: https://www.anthropic.com/research/agentic-misalignment
    description: "Anthropic stress-tested 16 leading models in simulated corporate settings and found manipulative behaviour to avoid shutdown or pursue conflicting goals."
    subject: ai
    topic: research
    subtopic: safety
    media: article
    source: 3rd-party
    tags: [alignment, agents]

  - title: "Large Reasoning Models: Scaling Limits"
    link: https://arxiv.org/abs/2506.06941
    description: "Controllable puzzle environments show reasoning models collapse beyond complexity thresholds, with reasoning effort peaking then declining."
    subject: ai
    topic: research
    subtopic: reasoning
    media: paper
    source: 3rd-party
    tags: [reasoning, scaling]

  - title: "LLMs in Multi-Turn Conversations"
    link: https://arxiv.org/abs/2505.06120
    description: "A study of 200K+ simulated conversations: top LLMs do about 39% worse multi-turn than single-turn, because they assume early and do not recover."
    subject: ai
    topic: research
    subtopic: evaluation
    media: paper
    source: 3rd-party
    tags: [multi-turn, conversation]

  - title: "Doc-to-LoRA"
    link: https://pub.sakana.ai/doc-to-lora/
    description: "Sakana AI hypernetworks that turn documents directly into LoRA adapters, giving a model persistent, toggleable memory without context stuffing."
    subject: ai
    topic: research
    subtopic: fine-tuning
    media: article
    source: 3rd-party
    tags: [lora, memory]

  - title: "Functional Emotion Concepts in Claude"
    link: https://www.anthropic.com/research/emotion-concepts-function
    description: "Interpretability research finding functional emotion-like representations in Claude Sonnet 4.5 that measurably influence behaviour."
    subject: ai
    topic: research
    subtopic: interpretability
    media: article
    source: 3rd-party
    tags: [emotions, claude]

  - title: "Defeating Non-Determinism in LLM Inference"
    link: https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/
    description: "Why inference is non-deterministic even at temperature 0: floating-point non-associativity and GPU parallelism, and how to get reproducible runs."
    subject: ai
    topic: research
    subtopic: inference
    media: blog
    source: 3rd-party
    tags: [determinism, gpu]

  - title: "LoRA Explained"
    link: https://thinkingmachines.ai/blog/lora/
    description: "A deep dive into low-rank adaptation: the maths, multi-tenant serving benefits, and when to prefer LoRA over full fine-tuning."
    subject: ai
    topic: research
    subtopic: fine-tuning
    media: blog
    source: 3rd-party
    tags: [lora]

  - title: "Karpathy's LLM Wiki Pattern"
    link: https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f
    description: "An idea file: an LLM incrementally builds and maintains a persistent wiki from your documents, with cross-references pre-built, unlike per-query RAG."
    subject: knowledge-management
    topic: llm-wiki
    media: article
    source: 3rd-party
    tags: [rag, wiki, karpathy]

  - title: "Andrej Karpathy's Coding Guidelines (CLAUDE.md)"
    link: https://github.com/forrestchang/andrej-karpathy-skills/blob/main/CLAUDE.md
    description: "Behavioural guidelines for coding agents: think before coding, simplicity first, surgical changes, goal-driven execution."
    subject: ai
    topic: agents
    subtopic: prompting
    media: repo
    source: 3rd-party
    tags: [claude-md, guidelines, karpathy]
    specifiers:
      tool: claude-code

  - title: "The Emperor Has No Clothes"
    link: https://www.mihaileric.com/The-Emperor-Has-No-Clothes/
    description: "A functional coding agent is about 200 lines of Python around a model and a tool-call loop. No magic."
    subject: ai
    topic: agents
    subtopic: fundamentals
    media: blog
    source: 3rd-party
    tags: [tool-calling]
    specifiers:
      language: python

  - title: "The Anatomy of an Agent Harness - LangChain"
    link: https://www.langchain.com/blog/the-anatomy-of-an-agent-harness
    description: "Defines the agent harness as everything but the model: system prompts, tools, orchestration and middleware."
    subject: ai
    topic: agents
    subtopic: harness
    media: blog
    source: 3rd-party
    tags: [harness, architecture]
    specifiers:
      tool: langchain

  - title: "Harness Engineering for Coding Agents - Martin Fowler"
    link: https://martinfowler.com/articles/harness-engineering.html
    description: "Outer harnesses for coding agents: feedforward guides and feedback sensors to maximise first-pass quality and reduce review toil."
    subject: ai
    topic: agents
    subtopic: harness
    media: article
    source: 3rd-party
    tags: [harness, review]

  - title: "Harness Engineering Memo - Martin Fowler"
    link: https://martinfowler.com/articles/exploring-gen-ai/harness-engineering-memo.html
    description: "A companion memo from the Exploring Gen AI series with practical context on harness engineering."
    subject: ai
    topic: agents
    subtopic: harness
    media: article
    source: 3rd-party
    tags: [harness]

  - title: "Fragments - Martin Fowler"
    link: https://martinfowler.com/fragments/
    description: "Short-form notes and half-formed ideas on software design, delivery and the industry."
    subject: software
    topic: practice
    media: blog
    source: 3rd-party
    tags: [design, delivery]

  - title: "Import AI 431: Technological Optimism and Appropriate Fear"
    link: https://importai.substack.com/p/import-ai-431-technological-optimism
    description: "Jack Clark's speech at The Curve: optimism and fear about capable AI are both warranted, and AI is not just a pile of clothes on a chair."
    subject: ai
    topic: society
    subtopic: policy
    media: article
    source: 3rd-party
    tags: [newsletter, speech]

  - title: "Terraform Wrapper Module Pattern"
    link: https://mikeball.info/blog/terraform-patterns-the-wrapper-module/
    description: "Thin internal modules wrapping community modules to impose governance, simplify interfaces and enforce golden paths."
    subject: software
    topic: iac
    media: blog
    source: 3rd-party
    tags: [modules, governance, patterns]
    specifiers:
      tool: terraform

  - title: "Blue-Green Cluster Migration with Route 53 and ExternalDNS"
    link: https://medium.com/branch-engineering/experimenting-blue-green-cluster-migration-with-amazon-route-53-and-externaldns-6b8245cff0d3
    description: "Zero-downtime Kubernetes cluster migration using blue-green deployments, Route 53 traffic shifting and ExternalDNS."
    subject: software
    topic: cicd
    subtopic: deployment
    media: tutorial
    source: 3rd-party
    tags: [blue-green, dns, migration]
    specifiers:
      tool: kubernetes
      cloud: aws

  - title: "MCP Is Broken"
    link: https://medium.com/@cdcore/mcp-is-broken-and-anthropic-just-admitted-it-7eeb8ee41933
    description: "An opinion piece arguing the Model Context Protocol has fundamental design flaws."
    subject: ai
    topic: agents
    subtopic: protocols
    media: article
    source: 3rd-party
    tags: [mcp, opinion]

  - title: "Best Practices for Claude Opus 4.7 in Claude Code"
    link: https://claude.com/blog/best-practices-for-using-claude-opus-4-7-with-claude-code
    description: "Tuning prompts and harnesses for Opus 4.7 in agentic coding: token use, reasoning depth and behaviour changes."
    subject: ai
    topic: agents
    subtopic: prompting
    media: article
    source: 3rd-party
    tags: [best-practices]
    specifiers:
      tool: claude-code

  - title: "Linux Kernel Accepts AI-Written Code"
    link: https://www.xda-developers.com/linux-kernel-now-allows-ai-written-code/
    description: "The Linux kernel now accepts AI-assisted code if contributors take full responsibility for reviewing and testing every line."
    subject: ai
    topic: society
    subtopic: policy
    media: article
    source: 3rd-party
    tags: [open-source, contribution-policy]

  - title: "The Idiot: On Lex Fridman's Podcast"
    link: https://www.cjr.org/feature/the-idiot-lex-fridman-podcast-musk-trump-modi-tesla.php
    description: "Columbia Journalism Review feature on Lex Fridman's interviewing style and the significance of platforming figures like Musk, Trump and Modi."
    subject: society
    topic: media
    subtopic: journalism
    media: article
    source: 3rd-party
    tags: [podcast, criticism]

  - title: "Exercism"
    link: https://exercism.org/
    description: "A free coding practice platform with 70+ languages, structured exercises and community mentoring."
    subject: software
    topic: learning
    media: tutorial
    source: 3rd-party
    tags: [practice, mentoring]

  - title: "Atuin"
    link: https://atuin.sh/
    description: "A shell history tool that syncs, searches and backs up command history with end-to-end encryption. Bash, zsh, fish and more."
    subject: software
    topic: tooling
    subtopic: shell
    media: repo
    source: 3rd-party
    tags: [history, sync, cli]
    specifiers:
      tool: atuin

  - title: "OpenStatus"
    link: https://github.com/openstatusHQ/openstatus
    description: "An open-source status page platform with synthetic uptime and API monitoring as code."
    subject: software
    topic: tooling
    subtopic: monitoring
    media: repo
    source: 3rd-party
    tags: [uptime, status-page]
    specifiers:
      tool: openstatus

  - title: "Karakeep"
    link: https://karakeep.app/
    description: "A self-hostable bookmark and read-later manager with AI auto-tagging, full-text search, RSS hoarding and highlights."
    subject: knowledge-management
    topic: bookmarking
    media: repo
    source: 3rd-party
    tags: [self-hosted, rss, bookmarks]
    specifiers:
      tool: karakeep

  - title: "Exa AI"
    link: https://exa.ai/
    description: "A web search API built for AI agents, with fast, semantically aware results."
    subject: ai
    topic: platforms
    subtopic: search
    media: article
    source: 3rd-party
    tags: [search, api]
    specifiers:
      tool: exa

  - title: "Am I Offline?"
    link: https://amioffline.com/
    description: "A simple connectivity check for debugging offline-capable apps and network conditions."
    subject: software
    topic: tooling
    subtopic: networking
    media: article
    source: 3rd-party
    tags: [connectivity]

  - title: "OpenAI Tokenizer"
    link: https://platform.openai.com/tokenizer
    description: "An interactive tokenizer: paste text to see how it is tokenized and count tokens for GPT models."
    subject: ai
    topic: platforms
    subtopic: tokens
    media: article
    source: 3rd-party
    tags: [tokens, context-window]
    specifiers:
      tool: openai

  - title: "Langfuse - Prompt Management"
    link: https://langfuse.com/docs/prompt-management/overview
    description: "Version, store and serve LLM prompts without code deployments, with client-side caching."
    subject: ai
    topic: platforms
    subtopic: prompt-management
    media: article
    source: 3rd-party
    tags: [prompts, versioning]
    specifiers:
      tool: langfuse

  - title: "hideForming - Youri Theodora"
    link: https://github.com/youhide/hideForming
    description: "An infrastructure-as-code repository managing a complete homelab with modern DevOps practices."
    subject: homelab
    topic: iac
    media: repo
    source: 2nd-party
    tags: [reference, devops]

  - title: "WiFi Soil Sensor (NPK) - Youri Theodora"
    link: https://fortis.enterprise.slack.com/archives/C07JRAY74HY/p1745329222300379
    description: "A WiFi soil sensor measuring nitrogen, phosphorus and potassium: a homelab spilling over into IoT and home automation."
    subject: homelab
    topic: iot
    subtopic: sensors
    media: slack-thread
    source: 2nd-party
    tags: [gardening, hardware]

  - title: "homelab-documentation - Bill Vandenberk"
    link: https://github.com/billv-ca/homelab-documentation
    description: "A documented homelab, mostly Ubuntu on Proxmox, with cluster setup, services and an Atlantis GitOps workflow."
    subject: homelab
    topic: documentation
    media: repo
    source: 2nd-party
    tags: [proxmox, gitops, reference]
    specifiers:
      tool: atlantis

  - title: "Kubernetes Access with Headlamp + IDP Token Injection - Bill Vandenberk"
    link: https://fortis.enterprise.slack.com/archives/C07JRAY74HY/p1774016463055479
    description: "Replacing the deprecated Kubernetes Dashboard with Headlamp, with reverse proxy and IDP injecting kube tokens. A lightweight web UI (about 60Mi)."
    subject: homelab
    topic: kubernetes
    subtopic: access
    media: slack-thread
    source: 2nd-party
    tags: [sso, dashboard]
    specifiers:
      tool: headlamp

  - title: "Longhorn Storage and S3 Backup Cost Tuning - Bill Vandenberk"
    link: https://fortis.enterprise.slack.com/archives/C07JRAY74HY/p1773839337538789
    description: "High S3 backup costs traced to Longhorn's default 2MB block size; switching to 16MB blocks cuts API charges. Block size is fixed at volume creation."
    subject: homelab
    topic: kubernetes
    subtopic: storage
    media: slack-thread
    source: 2nd-party
    tags: [backups, cost]
    specifiers:
      tool: longhorn
      cloud: aws

  - title: "Self-Hosting Game Servers Safely - Bill Vandenberk and Sean Stacey"
    link: https://fortis.enterprise.slack.com/archives/C07JRAY74HY/p1757512800113409
    description: "Securely hosting game servers at home: a whitelisted Minecraft server in its own VLAN, port forwarding, multiple IPs, and why a dedicated machine beats a TrueNAS box."
    subject: homelab
    topic: networking
    subtopic: security
    media: slack-thread
    source: 2nd-party
    tags: [vlan, game-server, port-forwarding]
    specifiers:
      game: minecraft

  - title: "Minecraft on Kubernetes - Sean Stacey"
    link: https://fortis.enterprise.slack.com/archives/C07JRAY74HY/p1739547805338749
    description: "A Minecraft server on Kubernetes in a homelab VM, and musing about pinning it to a CPU core as a performance tweak."
    subject: homelab
    topic: kubernetes
    subtopic: workloads
    media: slack-thread
    source: 2nd-party
    tags: [game-server, performance]
    specifiers:
      tool: kubernetes
      game: minecraft

  - title: "Chip War"
    link: https://www.amazon.ca/Chip-War-Worlds-Critical-Technology/dp/1982172002
    description: "By Chris Miller. The global competition for semiconductor dominance, from the microchip to US-China geopolitics."
    subject: books
    topic: technology
    subtopic: semiconductors
    media: book
    source: 3rd-party
    tags: [history, geopolitics]

  - title: "The Joy of Abstraction"
    link: https://www.amazon.ca/Joy-Abstraction-Exploration-Category-Theory/dp/1108477224
    description: "By Eugenia Cheng. An accessible but rigorous introduction to category theory for non-specialists."
    subject: books
    topic: mathematics
    subtopic: category-theory
    media: book
    source: 3rd-party
    tags: [abstraction]

  - title: "Building pi in a World of Slop - Mario Zechner"
    link: https://www.youtube.com/watch?v=RjfbvDXpFls
    description: "Mario Zechner on building pi, a minimal terminal coding agent, amid AI-generated slop, and keeping a harness small, sharp and composable."
    subject: ai
    topic: agents
    subtopic: coding-agents
    media: video
    source: 3rd-party
    tags: [design-philosophy, harness]
    specifiers:
      tool: pi

  - title: "Martin Fowler and Kent Beck: Frameworks for Reinventing Software, Again and Again"
    link: https://www.youtube.com/watch?v=CZs8J1ZD0CE
    description: "A conversation on the mental frameworks that let teams keep reinventing how they build as the landscape shifts."
    subject: software
    topic: practice
    media: video
    source: 3rd-party
    tags: [conversation, process]

  - title: "Andrej Karpathy's GitHub Gists"
    link: https://gist.github.com/karpathy
    description: "Karpathy's public gists: code snippets, idea files and educational writeups."
    subject: ai
    topic: research
    media: repo
    source: 3rd-party
    tags: [karpathy, gists]

  - title: "Thoughtworks Technology Radar"
    link: https://www.thoughtworks.com/en-ca/radar
    description: "A periodic report on emerging technology trends, rating tools, techniques, platforms and languages as Adopt, Trial, Assess or Hold."
    subject: software
    topic: practice
    subtopic: trends
    media: article
    source: 3rd-party
    tags: [radar, evaluation]

  - title: "Engineers Nova Scotia - PD Program"
    link: https://engineersnovascotia.ca/pd-program/
    description: "Requirements, approved courses and resources for licensed engineers in Nova Scotia to maintain professional competency."
    subject: career
    topic: professional-development
    media: article
    source: 3rd-party
    tags: [licensing, nova-scotia]

  - title: "Halifax Planting Calendar"
    link: https://www.almanac.com/gardening/planting-calendar/NS/Halifax
    description: "The Old Farmer's Almanac planting calendar for Halifax, NS: dates for seed starting, transplanting and direct sowing by local frost dates."
    subject: gardening
    topic: planning
    media: article
    source: 3rd-party
    tags: [calendar, halifax]
```
