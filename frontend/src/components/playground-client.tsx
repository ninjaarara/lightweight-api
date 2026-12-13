"use client";

import { useEffect, useState } from "react";
import { ApiPlayground, PLAYGROUND_ENDPOINTS, type EndpointId } from "./api-playground";

export function PlaygroundClient() {
  const [selectedEndpointId, setSelectedEndpointId] = useState<EndpointId>("dramaboxHome");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ep = params.get("endpoint");
    if (ep && PLAYGROUND_ENDPOINTS.some((item) => item.id === ep)) {
      setSelectedEndpointId(ep as EndpointId);
    }
  }, []);

  return (
    <ApiPlayground
      selectedEndpointId={selectedEndpointId}
      onSelectEndpointId={setSelectedEndpointId}
    />
  );
}
