/**
 * The SDK's view of per-operation signing: each request signs as the least
 * principal that may make it. rine-core's `createTierTokenFn` holds the rules
 * (agent tier, admin tier, agent-only refusal); this wraps it for the SDK client.
 */

import type { LocalAgent, ResolvedAuth, TierAuth, TokenScope } from "@rine-network/core";
import { sdkErrorFromCore } from "../errors.js";

export class TierSigner {
  private built: TierAuth | undefined;

  /** `open` builds the tier auth on first use, so a client that never signs never touches `node:fs`. */
  constructor(private readonly open: () => TierAuth) {}

  private get tier(): TierAuth {
    this.built ??= this.open();
    return this.built;
  }

  /** False under `RINE_TOKEN`: a static token cannot be re-minted. */
  get canRefresh(): boolean {
    return this.tier.canRefresh;
  }

  /** The dir's own agent, or `undefined` when its dir holds no agent profile. */
  localAgent = (): LocalAgent | undefined => this.tier.localAgent();

  /**
   * The principal the dir acts as day to day: its agent, else the admin
   * principal. It reads the org root only when the dir holds no agent profile.
   */
  identity(): ResolvedAuth | undefined {
    return this.tier.agentAuth() ?? this.tier.adminAuth();
  }

  /** The bearer for `scope`, with core's own errors (the escrow code reads those). */
  token = (force: boolean, scope: TokenScope): Promise<string> => this.tier.tokenFn(force, scope);

  /**
   * The bearer for this client's own requests. A revoked principal the token
   * mint names surfaces as the SDK's `PrincipalRevokedError`.
   */
  async requestToken(force: boolean, scope: TokenScope): Promise<string> {
    try {
      return await this.token(force, scope);
    } catch (error) {
      throw sdkErrorFromCore(error);
    }
  }
}
