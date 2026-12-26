import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  CandidateExtractionError,
  extractCandidateIntelligence,
  extractTextFromResumeBuffer,
} from '@/lib/intelligence/candidate';
import { reconcileExtractedEducation } from '@trace/shared';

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

    const contentType = req.headers.get('content-type') || '';
    let plainText = '';

    if (contentType.includes('application/json')) {
      const json = (await req.json().catch(() => null)) as { rawText?: unknown } | null;
      const rawText = typeof json?.rawText === 'string' ? json.rawText.trim() : '';
      if (rawText.length < 40) {
        return NextResponse.json(
          { error: 'Please paste at least 40 characters about your degree, skills, or projects.' },
          { status: 400 }
        );
      }
      if (rawText.length > 12000) {
        return NextResponse.json(
          { error: 'Pasted text is too long (max 12,000 characters).' },
          { status: 400 }
        );
      }
      plainText = rawText;
    } else {
      const formData = await req.formData().catch(() => null);
      const rawTextField = formData?.get('rawText');
      const file = formData?.get('resume');

      if (typeof rawTextField === 'string' && rawTextField.trim().length > 0) {
        const rawText = rawTextField.trim();
        if (rawText.length < 40) {
          return NextResponse.json(
            { error: 'Please paste at least 40 characters about your degree, skills, or projects.' },
            { status: 400 }
          );
        }
        if (rawText.length > 12000) {
          return NextResponse.json(
            { error: 'Pasted text is too long (max 12,000 characters).' },
            { status: 400 }
          );
        }
        plainText = rawText;
      } else if (file instanceof File) {
        if (file.size > 5 * 1024 * 1024) {
          return NextResponse.json({ error: 'File must be under 5 MB.' }, { status: 400 });
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        plainText = await extractTextFromResumeBuffer(buffer, file.type, file.name);
        if (plainText.trim().length < 40) {
          return NextResponse.json(
            { error: 'Could not extract readable text from this file. Please upload a text-based PDF or DOCX.' },
            { status: 400 }
          );
        }
      } else {
        return NextResponse.json(
          { error: 'Please select a PDF or DOCX file, or paste rough notes.' },
          { status: 400 }
        );
      }
    }

    const profile = await extractCandidateIntelligence({
      resumeText: plainText,
      userId: user.id,
    });
    const safeEducation = reconcileExtractedEducation(
      plainText,
      Array.isArray(profile.education) ? profile.education : []
    );
    return NextResponse.json({
      profile: {
        ...profile,
        education: safeEducation,
      },
    });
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
