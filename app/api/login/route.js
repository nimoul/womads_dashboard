import { NextResponse } from 'next/server';

export async function POST(request) {
  // 1. Bot Protection: Artificial Delay (1 second)
  await new Promise(resolve => setTimeout(resolve, 1000));

  try {
    const body = await request.json();
    const { username, password } = body;

    // 2. Verify against Environment Variables
    const validUser = process.env.DASHBOARD_USER;
    const validPass = process.env.DASHBOARD_PASSWORD;

    if (!validUser || !validPass) {
        return NextResponse.json({ success: false, message: 'Server configuration error: Missing credentials.' }, { status: 500 });
    }

    if (username === validUser && password === validPass) {
        // Create a simple session token (In production, use JWT)
        // For this dashboard, a base64 string of the pass works as a "bearer" token
        const token = Buffer.from(`${username}:${password}`).toString('base64');
        return NextResponse.json({ success: true, token });
    }

    return NextResponse.json({ success: false, message: 'Invalid credentials' }, { status: 401 });

  } catch (e) {
    return NextResponse.json({ success: false, message: 'Error processing request' }, { status: 500 });
  }
}
