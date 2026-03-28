/**
 * Platform registry for detecting and managing platforms
 */

import { PlatformConfig } from '@/types';
import { BasePlatformAdapter } from '@/core/base';

type AdapterConstructor = new (config: PlatformConfig) => BasePlatformAdapter;

export class PlatformRegistry {
  private static instance: PlatformRegistry;
  private platforms: Map<string, AdapterConstructor> = new Map();
  private configs: Map<string, PlatformConfig> = new Map();

  private constructor() {}

  static getInstance(): PlatformRegistry {
    if (!PlatformRegistry.instance) {
      PlatformRegistry.instance = new PlatformRegistry();
    }
    return PlatformRegistry.instance;
  }

  register(id: string, adapter: AdapterConstructor, config: PlatformConfig): void {
    this.platforms.set(id, adapter);
    this.configs.set(id, config);
  }

  detectPlatform(url: string): BasePlatformAdapter | null {
    for (const [id, config] of this.configs) {
      if (config.urlPattern.test(url)) {
        const AdapterClass = this.platforms.get(id);
        if (AdapterClass) {
          return new AdapterClass(config);
        }
      }
    }
    return null;
  }

  getPlatformId(url: string): string | null {
    for (const [id, config] of this.configs) {
      if (config.urlPattern.test(url)) {
        return id;
      }
    }
    return null;
  }

  getConfig(id: string): PlatformConfig | undefined {
    return this.configs.get(id);
  }

  getAllPlatforms(): PlatformConfig[] {
    return Array.from(this.configs.values());
  }

  getSupportedUrls(): string[] {
    return Array.from(this.configs.values()).map((c) => c.baseUrl);
  }
}

export const platformRegistry = PlatformRegistry.getInstance();
