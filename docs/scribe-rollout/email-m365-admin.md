**Subject:** Azure setup request: SHLC Scribe (about 1 hour)

Hi [Admin name],

We need two Azure resources set up for our new documentation app, SHLC Scribe. **Please do not start until I confirm our Microsoft BAA covers Azure App Service and Azure AI Speech.** Full instructions are in the GitHub repository at `docs/scribe-deployment.md`.

**1. Web app**
- Create a resource → Web App
- Name: `shlc-scribe` · Publish: Code · Runtime: Node 22 LTS · OS: Linux · Region: East US · Plan: Basic B1
- Authentication → Add identity provider → Microsoft → Workforce, single tenant → **Require authentication** → HTTP 302 redirect
- Configuration → General: HTTPS Only On · Minimum TLS 1.2 · Always On On · Startup command `npm start`
- Backups → enable daily backups

**2. Azure AI Speech**
- Create a resource → Speech · same region as the web app · Standard S0
- Send me the region name. Enter Key 1 directly in the web app settings below; please do not email the key.

**3. Web app environment variables**

| Name | Value |
|---|---|
| ADMIN_EMAILS | compliance@serenityhillslifecenter.org |
| DATA_DIR | /home/data |
| TZ | America/New_York |
| SCM_DO_BUILD_DURING_DEPLOYMENT | true |
| IDLE_MINUTES | 15 |
| AZURE_SPEECH_KEY | Key 1 from step 2 |
| AZURE_SPEECH_REGION | e.g. eastus |
| ANTHROPIC_API_KEY | I will enter this one myself |

**4. Deployment**
- Deployment Center → Source GitHub → repository `reboles-ai/SHLC`, main branch. The app is in the `scribe/` folder; after Azure creates the workflow file, let me know and I'll have it pointed at that folder.

**5. Security checks**
- Confirm multi-factor authentication is enforced for all staff accounts that will use the app
- Confirm SHLC phones used for sessions have screen lock and can be remotely wiped

Please reply when done with the web app URL, the region name and confirmation of the security checks.

Thank you,
Bobby Boles
Compliance Officer, Serenity Hills Life Center
