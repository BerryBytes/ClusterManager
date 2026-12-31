from pydantic import BaseModel


class GenerateKubeconfig(BaseModel):
    expiryTime: str
    clusterId: str

    class Config:
        populate_by_name = True
        json_schema_extra = {
            "example": {
                "expiryTime": "1h20m",
                "clusterId": "066de609-b04a-4b30-b46c-32537c7f1f6e",
            }
        }
