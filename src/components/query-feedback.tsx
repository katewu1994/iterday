import Button from '@mui/material/Button';
import { faAngleDown, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Icon } from './icon';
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
          <Button variant="outlined" startIcon={<Icon icon={faRotateRight} />} onClick={refresh}>
            Retry loading
          </Button>
        </>
      ) : !ready ? (
        <Loading />
      ) : hasMore ? (
        <Button
          className="load-more"
          variant="outlined"
          size="small"
          disabled={loading}
          startIcon={<Icon icon={faAngleDown} />}
          onClick={loadMore}
        >
          {loading ? 'Loading…' : 'Load more'}
        </Button>
      ) : null}
    </>
  );
}
