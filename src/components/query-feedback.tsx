import { Button } from './ui/button';
import { ErrorMessage, Loading } from './feedback';
export function QueryFeedback({
  ready,
  loading,
  error,
  hasMore,
  loadMore,
  refresh,
}: {
  ready: boolean;
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => void;
}) {
  return (
    <>
      {error ? (
        <>
          <ErrorMessage>{error}</ErrorMessage>
          <Button variant="outline" onClick={refresh}>
            Retry loading
          </Button>
        </>
      ) : !ready ? (
        <Loading />
      ) : hasMore ? (
        <Button variant="outline" size="sm" disabled={loading} onClick={loadMore}>
          {loading ? 'Loading…' : 'Load more'}
        </Button>
      ) : null}
    </>
  );
}
