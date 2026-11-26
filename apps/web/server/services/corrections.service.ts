import { db } from '@/server/db';
import { ai_corrections } from '@/server/db/schema';
import { eq, desc } from 'drizzle-orm';

export interface AiCorrectionRecord {
  id: string;
  userId: string;
  kind: 'vision' | 'text' | 'plan';
  input: any;
  aiOutput: any;
  finalOutput: any;
  createdAt: string;
}

let inMemoryCorrections: AiCorrectionRecord[] = [];

export function __resetCorrectionsForTesting() {
  inMemoryCorrections = [];
}

/**
 * Save an AI correction record when the user adjusts estimates before committing
 */
export async function saveAiCorrection(params: {
  userId: string;
  kind: 'vision' | 'text' | 'plan';
  input: any;
  aiOutput: any;
  finalOutput: any;
}): Promise<AiCorrectionRecord> {
  const newRecord: AiCorrectionRecord = {
    id: `corr-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    userId: params.userId,
    kind: params.kind,
    input: params.input,
    aiOutput: params.aiOutput,
    finalOutput: params.finalOutput,
    createdAt: new Date().toISOString(),
  };

  inMemoryCorrections.unshift(newRecord);

  try {
    const inserted = await db
      .insert(ai_corrections)
      .values({
        id: newRecord.id,
        user_id: params.userId,
        kind: params.kind,
        input: params.input,
        ai_output: params.aiOutput,
        final_output: params.finalOutput,
      })
      .returning();

    if (inserted && inserted[0]) {
      newRecord.id = inserted[0].id;
    }
  } catch {
    // In-memory fallback
  }

  return newRecord;
}

/**
 * Fetch 10 most recent corrections for user to inject into few-shot AI prompts
 */
export async function getRecentCorrections(
  userId: string,
  limit = 10
): Promise<AiCorrectionRecord[]> {
  try {
    const rows = await db
      .select()
      .from(ai_corrections)
      .where(eq(ai_corrections.user_id, userId))
      .orderBy(desc(ai_corrections.created_at))
      .limit(limit);

    if (rows && rows.length > 0) {
      return rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        kind: r.kind as any,
        input: r.input,
        aiOutput: r.ai_output,
        finalOutput: r.final_output,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));
    }
  } catch {
    // In-memory fallback
  }

  return inMemoryCorrections
    .filter((c) => c.userId === userId)
    .slice(0, limit);
}
