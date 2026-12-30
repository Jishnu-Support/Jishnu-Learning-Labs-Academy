import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BrandLogo } from '../components/brand-logo';
import { Field } from '../components/field';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type VerifiedCredential = {
  type: 'SKILL_BADGE' | 'CERTIFICATE';
  valid: boolean;
  title: string;
  skillTag?: string;
  recipientName: string;
  organizationName: string;
  issuedAt: string;
  code: string;
};

export function PublicVerifyPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const [inputCode, setInputCode] = useState(code);

  const verifyQuery = useQuery({
    queryKey: ['public-verify', code],
    queryFn: () => api<{ credential: VerifiedCredential }>(`/public/verify/${encodeURIComponent(code)}`),
    enabled: Boolean(code),
    retry: false,
  });

  return (
    <section className="narrow-card card" style={{ marginTop: '40px' }}>
      <BrandLogo className="registration-logo" />
      <p className="eyebrow">CREDENTIAL VERIFICATION</p>
      <h1>Verify Certificate or Skill Badge</h1>
      <form
        className="inline-input"
        style={{ marginBottom: '18px' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (inputCode.trim()) navigate(`/verify/${encodeURIComponent(inputCode.trim())}`);
        }}
      >
        <Field label="Verification Code" value={inputCode} onChange={(e) => setInputCode(e.target.value)} placeholder="Enter verification code" />
        <Button type="submit">Verify</Button>
      </form>

      {verifyQuery.isLoading && <p className="loading">Verifying credential…</p>}
      {verifyQuery.error && (
        <p className="notice notice-error" role="alert">
          {verifyQuery.error instanceof ApiError ? verifyQuery.error.message : 'Credential not found.'}
        </p>
      )}
      {verifyQuery.data?.credential && (
        <div className="notice notice-success" role="status">
          <p><strong>Verified {verifyQuery.data.credential.type.replace('_', ' ')}</strong></p>
          <p><strong>Recipient:</strong> {verifyQuery.data.credential.recipientName}</p>
          <p><strong>Title:</strong> {verifyQuery.data.credential.title}</p>
          {verifyQuery.data.credential.skillTag && <p><strong>Skill:</strong> {verifyQuery.data.credential.skillTag}</p>}
          <p><strong>Organization:</strong> {verifyQuery.data.credential.organizationName}</p>
          <p><strong>Issued:</strong> {new Date(verifyQuery.data.credential.issuedAt).toLocaleDateString()}</p>
          <p><strong>Code:</strong> <code>{verifyQuery.data.credential.code}</code></p>
        </div>
      )}
      <p className="form-foot"><Link to="/student/login">Back to Sign In</Link></p>
    </section>
  );
}
