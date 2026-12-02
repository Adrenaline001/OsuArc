import React, {
  useState, createContext, useEffect, useCallback, PropsWithChildren, useContext,
} from 'react';
import { MetricsV2 } from '../../models/metrics';

export interface Status {
  online: boolean
  metrics: MetricsV2 | null
  loading: boolean
  collectMetrics: () => void
}

const defaultContext: Status = {
  online: false,
  metrics: null,
  loading: true,
  collectMetrics: () => null,
};

export const StatusContext = createContext<Status>(defaultContext);

const StatusProvider: React.FC<PropsWithChildren<any>> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(false)
  const [metrics, setMetrics] = useState<MetricsV2 | null>(null)

  const collectMetrics = useCallback(async () => {
    try {
      const [isOnline, data] = await window.electron.getMetrics();
      setOnline(isOnline);
      if (data) setMetrics(data);
    } catch {
      setOnline(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    collectMetrics();
    const interval = setInterval(collectMetrics, 15000);
    const onOnline = () => collectMetrics();
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if (window.electron.listenForServerDown) {
      window.electron.listenForServerDown((down: boolean) => {
        setOnline(!down);
        if (!down) collectMetrics();
      });
    }
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return (
    <StatusContext.Provider
      value={{ online, metrics, loading, collectMetrics }}
    >
      {children}
    </StatusContext.Provider>
  );
};

export const useStatus = () => useContext(StatusContext)

export default StatusProvider;
