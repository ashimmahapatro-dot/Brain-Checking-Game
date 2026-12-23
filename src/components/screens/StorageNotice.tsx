export function StorageNotice({ message }: { message: string }) {
  return (
    <p role="alert" className="card text-[var(--danger)]" data-testid="storage-notice">
      {message}
    </p>
  );
}
