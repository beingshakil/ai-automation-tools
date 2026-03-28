/**
 * Custom system prompt storage operations
 */

import { STORAGE_KEYS } from '@/types';

export interface CustomSystemPrompt {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

export class SystemPromptStorage {
  async getAll(): Promise<CustomSystemPrompt[]> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SYSTEM_PROMPTS);
    return result[STORAGE_KEYS.SYSTEM_PROMPTS] || [];
  }

  async save(prompts: CustomSystemPrompt[]): Promise<void> {
    await chrome.storage.local.set({
      [STORAGE_KEYS.SYSTEM_PROMPTS]: prompts,
    });
  }

  async add(
    prompt: Pick<CustomSystemPrompt, 'name' | 'description'>
  ): Promise<CustomSystemPrompt> {
    const prompts = await this.getAll();
    const newPrompt: CustomSystemPrompt = {
      ...prompt,
      id: `custom_${Date.now()}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    prompts.push(newPrompt);
    await this.save(prompts);
    return newPrompt;
  }

  async update(
    id: string,
    updates: Partial<Pick<CustomSystemPrompt, 'name' | 'description'>>
  ): Promise<void> {
    const prompts = await this.getAll();
    const index = prompts.findIndex((p) => p.id === id);
    if (index !== -1) {
      prompts[index] = {
        ...prompts[index],
        ...updates,
        updatedAt: Date.now(),
      };
      await this.save(prompts);
    }
  }

  async delete(id: string): Promise<void> {
    const prompts = await this.getAll();
    const filtered = prompts.filter((p) => p.id !== id);
    await this.save(filtered);
  }

  async getById(id: string): Promise<CustomSystemPrompt | null> {
    const prompts = await this.getAll();
    return prompts.find((p) => p.id === id) || null;
  }

  async clear(): Promise<void> {
    await chrome.storage.local.remove(STORAGE_KEYS.SYSTEM_PROMPTS);
  }
}
