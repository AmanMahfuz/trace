import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  CandidateExtractionError,
  extractCandidateIntelligence,
  extractTextFromResumeBuffer,
} from '@/lib/intelligence/candidate';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient(req);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit(user.id, 'extract', 15);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (15/hour). Please wait before uploading another resume.' },
        { status: 429 }
      );
    }

    const formData = await req.formData().catch(() => null);
    const file = formData?.get('resume');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Please select a PDF or DOCX file.' }, { status: 400 });
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'File must be under 5 MB.' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const plainText = await extractTextFromResumeBuffer(buffer, file.type, file.name);

    if (plainText.trim().length < 40) {
      return NextResponse.json(
        { error: 'Could not extract readable text from this file. Please upload a text-based PDF or DOCX.' },
        { status: 400 }
      );
    }

    const profile = await extractCandidateIntelligence({
      resumeText: plainText,
      userId: user.id,
    });
    return NextResponse.json({ profile });
  } catch (err) {
    if (err instanceof CandidateExtractionError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return NextResponse.json(
      { error: 'Failed to extract resume details. Please try again.' },
      { status: 500 }
    );
  }
}
