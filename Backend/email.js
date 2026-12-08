const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');

// Since the EB instance role has SESFullAccess, no credentials needed here.
// The SDK automatically picks them up from the instance metadata.
const client = new SESClient({ region: 'us-east-2' });

const FROM_ADDRESS = 'julianboone2004@gmail.com'; // your verified SES identity

async function sendEmail(to, subject, htmlBody, textBody) {
    const command = new SendEmailCommand({
        Source: FROM_ADDRESS,
        Destination: { ToAddresses: [to] },
        Message: {
            Subject: { Data: subject, Charset: 'UTF-8' },
            Body: {
                Html: { Data: htmlBody, Charset: 'UTF-8' },
                Text: { Data: textBody || subject, Charset: 'UTF-8' },
            },
        },
    });

    try {
        await client.send(command);
        console.log(`Email sent to ${to}: ${subject}`);
    } catch (err) {
        // Log but don't crash the app if email fails
        console.error('SES error:', err.message);
    }
}

// ── Email templates ──────────────────────────────────────────────────────────

function sendWelcomeEmail(to, firstname) {
    return sendEmail(
        to,
        'Welcome to TC-Pipe',
        `<h2>Welcome, ${firstname}!</h2>
         <p>Your TC-Pipe account is set up and ready to go.</p>
         <p>Start by adding your first deal from the dashboard.</p>`,
        `Welcome, ${firstname}! Your TC-Pipe account is ready.`
    );
}

module.exports = { sendEmail, sendWelcomeEmail };