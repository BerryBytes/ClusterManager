import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class KubeVersion(BaseModel):
    name: str
    kube_version: str
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), alias="_id")
    active: bool

    class Config:
        from_attributes = True
