import { NextResponse } from 'next/server';

export async function POST(request) {
  // Anti-bot delay (1 second)
  await new Promise(resolve => setTimeout(resolve, 1000));

  try {
    const body = await request.json();
    const { username, password } = body;

    const validUser = process.env.DASHBOARD_USER;
    const validPass = process.env.DASHBOARD_PASSWORD;

    if (!validUser || !validPass) {
        return NextResponse.json({ success: false, message: 'Server misconfigured (Missing ENV variables)' }, { status: 500 });
    }

    if (username === validUser && password === validPass) {
        // Simple Bearer Token generation
        const token = Buffer.from(`${username}:${password}`).toString('base64');
        return NextResponse.json({ success: true, token });
    }

    return NextResponse.json({ success: false, message: 'Invalid credentials' }, { status: 401 });

  } catch (e) {
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
