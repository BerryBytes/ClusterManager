"""Model representing a host Kubernetes cluster."""
import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class HostCluster(BaseModel):
    """Represents the details of a host cluster."""

    id: str = Field(default_factory=lambda: str(uuid.uuid4()), alias="_id")
    name: str = Field(...)
    region: str = Field(...)
    provider: str = Field(...)
    nodes: int = Field(...)
    active: bool = Field(...)
    version: str = Field(...)
    userId: str = Field(alias="user_id")
    created: datetime = Field(default_factory=datetime.now)
    updated: datetime = Field(default_factory=datetime.now)

    class Config:
        """Pydantic configuration for field population and schema examples."""

        populate_by_name = True
        json_schema_extra = {
            "example": {
                "name": "cluster 1",
                "region": "us-east-1",
                "provider": "aws",
                "nodes": 1,
                "active": False,
                "version": "1.25",
            }
        }
